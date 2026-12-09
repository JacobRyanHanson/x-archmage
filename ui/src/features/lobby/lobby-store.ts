/**
 * The server lobby's data, as TablesPanel kept it (docs/spec/client-behavior.md §2.1–2.4):
 *
 * - the lobby chat is joined the first time the lobby is shown and kept until disconnect (hideTables), so it keeps
 *   receiving while a game is on screen;
 * - the data is watched only while the lobby is on screen (TablesPane.activated / deactivated). The bridge reads it at
 *   the old cadences and pushes what changed (Feeds.java): tables every 5–9 s, users every 10–17 s, finished matches
 *   every 30–53 s while "Finished" is selected, and the server messages on the first table refresh and then every
 *   61st. Toggling "Finished" refreshes all three at once (startUpdateTasks(true)).
 */
import { create } from 'zustand';
import { bridge, sessionOrNull } from '@/bridge/client';
import type { MatchView, RoomUsersView, TableView } from '@/bridge/types';
import { joinChat, leaveChat } from '@/state/chats';

interface LobbyState {
  roomId: string | null;
  chatId: string | null;
  tables: TableView[];
  finished: MatchView[];
  users: RoomUsersView | null;
  serverMessages: string[];
  /** the server runs in test mode (quick-start buttons) */
  testMode: boolean;
  /** false until the first table list arrives */
  loaded: boolean;
}

const EMPTY: LobbyState = {
  roomId: null,
  chatId: null,
  tables: [],
  finished: [],
  users: null,
  serverMessages: [],
  testMode: false,
  loaded: false,
};

export const useLobby = create<LobbyState>()(() => EMPTY);

/** the room whose chat is joined (once per connection) */
let joined: { roomId: string; chatId: string | null; ready: Promise<string | null> } | null = null;

function joinLobby(roomId: string): Promise<string | null> {
  if (joined?.roomId === roomId) return joined.ready;
  const ready = (async () => {
    // MageRemoteException → nothing, as SessionHandler did
    const [testMode, chatId] = await Promise.all([
      sessionOrNull<boolean>('isTestMode'),
      sessionOrNull<string | null>('getRoomChatId', roomId),
    ]);
    useLobby.setState({ testMode: Boolean(testMode) });
    if (!chatId) return null;
    await joinChat(chatId).catch(() => undefined);
    if (joined?.roomId === roomId) joined.chatId = chatId;
    useLobby.setState({ chatId });
    return chatId;
  })();
  joined = { roomId, chatId: null, ready };
  return ready;
}

/** hideTables on disconnect: leave the lobby chat and forget the lobby */
export function hideLobby(): void {
  stopWatching?.();
  if (joined?.chatId) leaveChat(joined.chatId);
  joined = null;
  useLobby.setState(EMPTY);
}

let stopWatching: (() => void) | null = null;
let toggleFinished: ((withFinished: boolean) => void) | null = null;

/** the new table list, keeping the object of each table that did not change (its row is not drawn again) */
function keepUnchanged(previous: TableView[], next: TableView[]): TableView[] {
  const before = new Map(previous.map((t) => [t.tableId, t]));
  return next.map((t) => {
    const old = before.get(t.tableId);
    return old && JSON.stringify(old) === JSON.stringify(t) ? old : t;
  });
}

/**
 * The lobby is on screen (TablesPane.activated): join the room's chat if not yet, then watch its data. Returns the
 * cleanup for when it leaves the screen, which stops the watching only.
 */
export function showLobby(roomId: string, withFinished: boolean): () => void {
  stopWatching?.();
  useLobby.setState({ roomId });
  const tables = `tables:${roomId}`;
  const users = `users:${roomId}`;
  const finished = `finished:${roomId}`;
  const stops: (() => void)[] = [];
  let unwatchFinished: (() => void) | null = null;
  let started = false;

  const setFinished = (on: boolean) => {
    if (on) unwatchFinished ??= bridge.watch(finished);
    else {
      unwatchFinished?.();
      unwatchFinished = null;
      useLobby.setState({ finished: [] });
    }
  };

  const start = () => {
    started = true;
    stops.push(
      bridge.onFeed<TableView[]>(tables, (list) =>
        useLobby.setState((s) => ({ tables: keepUnchanged(s.tables, list), loaded: true })),
      ),
      bridge.onFeed<string[]>(`serverMessages:${roomId}`, (list) =>
        useLobby.setState({ serverMessages: list.filter(Boolean) }),
      ),
      bridge.onFeed<RoomUsersView[]>(users, (list) => useLobby.setState({ users: list[0] ?? null })),
      bridge.onFeed<MatchView[]>(finished, (list) => useLobby.setState({ finished: list })),
      bridge.watch(tables),
      bridge.watch(users),
    );
    setFinished(withFinished);
  };

  // showTables: the data is watched once the chat is joined; with no lobby chat there is no lobby
  void joinLobby(roomId).then((chatId) => {
    if (stopWatching === stop && chatId) start();
  });

  const stop = () => {
    for (const s of stops.splice(0)) s();
    unwatchFinished?.();
    unwatchFinished = null;
    if (stopWatching === stop) {
      stopWatching = null;
      toggleFinished = null;
    }
  };
  stopWatching = stop;
  // only once watching has begun (before the chat is joined there is nothing to refresh)
  toggleFinished = (on) => {
    if (!started) return;
    if (on && unwatchFinished) bridge.refresh(finished);
    setFinished(on);
    bridge.refresh(tables);
    bridge.refresh(users);
  };
  return stop;
}

/** the "Finished" toggle: shows (and watches) the finished matches, and refreshes everything at once */
export function showFinishedMatches(on: boolean): void {
  toggleFinished?.(on);
}
