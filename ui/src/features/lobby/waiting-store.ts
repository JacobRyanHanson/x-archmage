/**
 * The tables you sit at while they wait for players (TableWaitingDialog, docs/spec/client-behavior.md §4). Each
 * JOINED_TABLE opens one: its chat is joined and the table is watched (the bridge reads it every second and pushes it
 * when it changed, Feeds.java) until it starts, is removed, or you leave. Closing never tells the server anything:
 * only Cancel leaves the table.
 */
import { playSound } from '@/state/sounds';
import { create } from 'zustand';
import { bridge, session } from '@/bridge/client';
import type { TableView } from '@/bridge/types';
import { useApp } from '@/state/app';
import { joinChat, leaveChat, useChats } from '@/state/chats';

export interface WaitingTable {
  roomId: string;
  tableId: string;
  isTournament: boolean;
  chatId: string;
  /** Start and the seat moves are the owner's only */
  isOwner: boolean;
  /** the table as last pushed (null until the first) */
  table: TableView | null;
}

export const useWaiting = create<{ tables: WaitingTable[] }>(() => ({ tables: [] }));

/** the stop function of each waiting table's watch */
const watches = new Map<string, () => void>();

const patch = (tableId: string, change: Partial<WaitingTable>) =>
  useWaiting.setState((s) => ({
    tables: s.tables.map((t) => (t.tableId === tableId ? { ...t, ...change } : t)),
  }));

/** seats with a person in them (UpdateSeatsTask.getPlayersCount); an open seat has no player but is typed HUMAN */
const humans = (table: TableView) =>
  table.seats.filter((seat) => seat.playerId != null && seat.playerType === 'HUMAN').length;

/** JOINED_TABLE (MageFrame.showTableWaitingDialog → showDialog) */
export async function openWaiting(roomId: string, tableId: string, isTournament: boolean): Promise<void> {
  if (useWaiting.getState().tables.some((t) => t.tableId === tableId)) closeWaiting(tableId);
  const [chatId, owner] = await Promise.all([
    session<string | null>('getTableChatId', tableId),
    session<boolean>('isTableOwner', roomId, tableId),
  ]);
  if (!chatId) return;
  await joinChat(chatId);
  useWaiting.setState((s) => ({
    tables: [...s.tables, { roomId, tableId, isTournament, chatId, isOwner: Boolean(owner), table: null }],
  }));
  watchTable(roomId, tableId);
}

/** UpdateSeatsTask: the table as the bridge reads it every second; who joined or left by the seated count */
function watchTable(roomId: string, tableId: string): void {
  const topic = `table:${roomId}:${tableId}`;
  let lastCount: number | null = null;
  const offFeed = bridge.onFeed<TableView | null>(topic, (table) => {
    if (!watches.has(tableId)) return;
    // started (the START_* callback takes you there), removed, or gone: the dialog closes itself
    if (!table || (table.tableState !== 'WAITING' && table.tableState !== 'READY_TO_START')) {
      closeWaiting(tableId);
      return;
    }
    const count = humans(table);
    if (lastCount != null && lastCount > 0 && count !== lastCount) {
      const title =
        count === table.seats.length
          ? 'The game can start.'
          : count > lastCount
            ? 'New player joined your game.'
            : 'A player left your game.';
      useApp.getState().notify({ tone: 'info', title });
      playSound(
        count === table.seats.length ? 'gameCanStart' : count > lastCount ? 'playerJoined' : 'playerLeft',
      );
    }
    lastCount = count;
    patch(tableId, { table });
  });
  const unwatch = bridge.watch(topic);
  watches.set(tableId, () => {
    offFeed();
    unwatch();
  });
}

function stopWatching(tableId: string): void {
  watches.get(tableId)?.();
  watches.delete(tableId);
}

/** doClose: stop watching and leave the chat; the seat is kept */
export function closeWaiting(tableId: string): void {
  const entry = useWaiting.getState().tables.find((t) => t.tableId === tableId);
  stopWatching(tableId);
  if (!entry) return;
  leaveChat(entry.chatId);
  useWaiting.setState((s) => ({ tables: s.tables.filter((t) => t.tableId !== tableId) }));
}

/** the connection is gone: forget every waiting table without asking the server */
export function dropWaiting(): void {
  for (const tableId of [...watches.keys()]) stopWatching(tableId);
  for (const t of useWaiting.getState().tables) useChats.getState().close(t.chatId);
  useWaiting.setState({ tables: [] });
}

/** Start (owner, READY_TO_START): the match or the tournament */
export async function startWaiting(tableId: string): Promise<void> {
  const t = useWaiting.getState().tables.find((x) => x.tableId === tableId);
  if (!t) return;
  const started = await session<boolean>(
    t.isTournament ? 'startTournament' : 'startMatch',
    t.roomId,
    tableId,
  );
  if (started) closeWaiting(tableId);
}

/** Cancel: leave the table (the owner's leaving removes it). Refused once it started, and the dialog stays. */
export async function leaveWaiting(tableId: string): Promise<void> {
  const t = useWaiting.getState().tables.find((x) => x.tableId === tableId);
  if (!t) return;
  try {
    if (!(await session<boolean>('leaveTable', t.roomId, tableId))) return;
  } catch {
    // swallowed; the dialog closes
  }
  closeWaiting(tableId);
}

/** Move Up / Move Down (owner, READY_TO_START): 0-based rows, nothing past either end; true when sent */
export async function swapSeats(tableId: string, row: number, to: number): Promise<boolean> {
  const t = useWaiting.getState().tables.find((x) => x.tableId === tableId);
  if (!t?.table || to < 0 || to >= t.table.seats.length || row === to) return false;
  await session('swapSeats', t.roomId, tableId, row, to);
  return true;
}
