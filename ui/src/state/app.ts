import { create } from 'zustand';
import type { GameEndView, UserRequestMessage } from '@/bridge/types';
import type { LogEntry } from './games';

export type ConnectionStatus = 'offline' | 'connecting' | 'online';

/** Top-level screens. Game-like screens are keyed by their engine id so several can be open at once. */
export type Route =
  | { screen: 'home' }
  | { screen: 'lobby' }
  | { screen: 'game'; gameId: string }
  | { screen: 'draft'; draftId: string }
  | { screen: 'tournament'; tournamentId: string; tableId: string }
  | { screen: 'construct'; editorId: string };

export interface Notice {
  id: number;
  tone: 'info' | 'success' | 'warning' | 'danger';
  title: string;
  body?: string;
  /** sticky notices stay until dismissed (errors, server messages) */
  sticky?: boolean;
}

/** END_GAME_INFO, kept app-wide: the summary outlives the game table, which closes itself 8 s after the end. */
export interface GameEnd {
  view: GameEndView;
  /** the game that ended (the one you played that is over): closing this leaves its table */
  gameId?: string;
  /** the game's log as it stood at the end, for "Save log" */
  log: LogEntry[];
  /** shown by the app the moment you were out (conceded, quit, lost while the others play on), before the server's */
  early?: boolean;
}

export interface MessageDialog {
  id: number;
  title: string;
  message: string;
}

interface AppState {
  bridgeVersion: string | null;
  cardDatabaseReady: boolean;
  connection: ConnectionStatus;
  serverLabel: string | null;
  username: string | null;
  mainRoomId: string | null;
  serverMessages: string[];
  route: Route;
  history: Route[];
  notices: Notice[];
  messageDialogs: MessageDialog[];
  gameEnd: GameEnd | null;
  /** the games whose Defeat was shown early, with how you went out ("You conceded on turn 5."): the server's summary
   * replaces it while it shows, and isn't shown after; the prompt bar says it, with Leave table */
  endedEarly: Record<string, string>;
  userRequests: UserRequestMessage[];
  /** the game whose chat shows its requests (the side panel's), so they don't also come up as a dialog */
  requestsInChat: string | null;
  reconnectOffer: { keepMySessionActive: boolean } | null;
}

interface AppActions {
  navigate: (route: Route) => void;
  back: () => void;
  notify: (notice: Omit<Notice, 'id'>) => void;
  dismissNotice: (id: number) => void;
  showMessage: (title: string, message: string) => void;
  closeMessage: (id: number) => void;
  showGameEnd: (end: GameEnd) => void;
  closeGameEnd: () => void;
  pushUserRequest: (request: UserRequestMessage) => void;
  /** a request answered: gone from the queue */
  dropUserRequest: (request: UserRequestMessage) => void;
}

let nextId = 1;

/** when each request came (Date.now()), to place it among the game's messages in the notifications */
const requestTimes = new WeakMap<UserRequestMessage, number>();
export const requestTime = (request: UserRequestMessage) => requestTimes.get(request) ?? 0;

export const useApp = create<AppState & AppActions>()((set) => ({
  bridgeVersion: null,
  cardDatabaseReady: false,
  connection: 'offline',
  serverLabel: null,
  username: null,
  mainRoomId: null,
  serverMessages: [],
  route: { screen: 'home' },
  history: [],
  notices: [],
  messageDialogs: [],
  gameEnd: null,
  endedEarly: {},
  userRequests: [],
  requestsInChat: null,
  reconnectOffer: null,
  navigate: (route) =>
    set((state) =>
      sameRoute(state.route, route) ? state : { route, history: [...state.history.slice(-20), state.route] },
    ),
  back: () =>
    set((state) => {
      const previous = state.history.at(-1);
      return previous ? { route: previous, history: state.history.slice(0, -1) } : state;
    }),
  notify: (notice) => {
    const id = nextId++;
    set((state) => ({ notices: [...state.notices, { ...notice, id }] }));
    if (!notice.sticky) {
      window.setTimeout(() => useApp.getState().dismissNotice(id), notice.tone === 'danger' ? 9000 : 5000);
    }
  },
  dismissNotice: (id) => set((state) => ({ notices: state.notices.filter((n) => n.id !== id) })),
  showMessage: (title, message) =>
    set((state) => ({ messageDialogs: [...state.messageDialogs, { id: nextId++, title, message }] })),
  closeMessage: (id) => set((state) => ({ messageDialogs: state.messageDialogs.filter((m) => m.id !== id) })),
  showGameEnd: (gameEnd) =>
    set((s) => ({
      gameEnd,
      endedEarly:
        gameEnd.early && gameEnd.gameId
          ? { ...s.endedEarly, [gameEnd.gameId]: gameEnd.view.gameInfo }
          : s.endedEarly,
    })),
  closeGameEnd: () => set({ gameEnd: null }),
  pushUserRequest: (request) => {
    requestTimes.set(request, Date.now());
    set((state) => ({ userRequests: [...state.userRequests, request] }));
  },
  dropUserRequest: (request) =>
    set((state) => ({ userRequests: state.userRequests.filter((r) => r !== request) })),
}));

function sameRoute(a: Route, b: Route): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
