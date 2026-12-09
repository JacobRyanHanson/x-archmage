/**
 * The New Table dialog's OK (NewTableDialog.btnOKActionPerformed, docs/spec/client-behavior.md §3.1): create the
 * table, seat the AIs in order with their decks, then join yourself with the table's password. A seat that can't
 * join takes the table down again; any error also removes the table and reports.
 */
import { bridgeApi, session, errorMessage } from '@/bridge/client';
import type {
  MatchOptions,
  MultiplayerAttackOption,
  PlayerType,
  RangeOfInfluence,
  TableView,
} from '@/bridge/types';
import { deckAt } from '@/features/decks/library';
import { useApp } from '@/state/app';
import { seatDeck, seatName, toMatchOptions, type CustomOptions, type TableSettings } from './tableSettings';

/** the emblem decks' cards (empty when emblems are off or no deck is chosen) */
export async function addEmblems(options: MatchOptions, s: CustomOptions): Promise<void> {
  options.perPlayerEmblemCards =
    s.emblems && s.perPlayerEmblems ? (await deckAt(s.perPlayerEmblems)).cards : [];
  options.globalEmblemCards = s.emblems && s.globalEmblems ? (await deckAt(s.globalEmblems)).cards : [];
}

export interface CreateRequest {
  roomId: string;
  username: string;
  /** with the effective game and deck type already resolved */
  settings: TableSettings;
  /** each extra seat's resolved type */
  seatTypes: PlayerType[];
  range: RangeOfInfluence;
  attack: MultiplayerAttackOption;
  /** the ignore list for this server */
  banned: string[];
}

/** true once you sit at the new table (the waiting dialog follows from JOINED_TABLE) */
export async function createTable(req: CreateRequest): Promise<boolean> {
  const { roomId, username, settings: s, seatTypes } = req;
  let tableId: string | null = null;
  try {
    const base = await bridgeApi<MatchOptions>('newMatchOptions', s.name, s.gameType, false);
    const options = toMatchOptions(base, s, req);
    await addEmblems(options, s);
    const table = await session<TableView | null>('createTable', roomId, options);
    if (!table) {
      useApp.getState().showMessage('Error', 'Error creating table.');
      return false;
    }
    tableId = table.tableId;
    // open (human) seats wait for people
    for (const [i, type] of seatTypes.entries()) {
      if (type === 'HUMAN') continue;
      const deck = await deckAt(seatDeck(s, i));
      if (
        !(await session<boolean>(
          'joinTable',
          roomId,
          tableId,
          seatName(i),
          type,
          s.seatSkills[i] ?? 2,
          deck,
          '',
        ))
      ) {
        await session('removeTable', roomId, tableId);
        return false;
      }
    }
    const deck = await deckAt(s.deck);
    if (await session<boolean>('joinTable', roomId, tableId, username, 'HUMAN', 1, deck, s.password))
      return true;
    await session('removeTable', roomId, tableId);
    return false;
  } catch (e) {
    if (tableId) await session('removeTable', roomId, tableId).catch(() => undefined);
    useApp.getState().showMessage('CLIENT - error on join table', errorMessage(e));
    return false;
  }
}
