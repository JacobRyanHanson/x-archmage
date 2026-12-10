/**
 * Per-game client state. Mirrors the former GamePanel/LastGameData contract
 * (docs/spec/game-client-behavior.md §1.3, §2): every GameView-carrying callback REPLACES
 * game, showPlayable, options and targets — nothing is merged.
 */
import { create } from 'zustand';
import type {
  AbilityPickerView,
  CallbackPayload,
  CardsView,
  ChatMessage,
  ChoiceData,
  GameClientMessage,
  GameView,
} from '@/bridge/types';
import { bridgeApi } from '@/bridge/client';
import { useApp } from './app';
import { tidyServerText } from './serverText';
import { gameSounds } from './gameSounds';
import { hotkeyText, type HotkeyId } from './hotkeys';
import { playSound } from './sounds';
import { logActor, type LogActor } from './logActor';

export type FeedbackMode = 'INFORM' | 'QUESTION' | 'CANCEL' | 'SELECT' | 'CONFIRM' | 'END';

/** The prompt bar's state: what the server asked and which answer buttons exist. */
export interface Feedback {
  mode: FeedbackMode;
  message: string;
  messageId: number;
  /** for GAME_TARGET: required targets have no Cancel until the server offers "Done" */
  required?: boolean;
  /**
   * What prepareFeedback saw when this prompt arrived (§2.2 step 11, G5): the options behind the button labels,
   * Special and the secondary line, and whether Special was offered. Later updates don't reset them.
   */
  options?: Record<string, unknown> | null;
  special?: boolean;
  /** an answer to it has been sent (markAnswered) */
  answered?: boolean;
}

/**
 * A question put to every player at once (the mulligan: HumanPlayer.askMulligan). While it is unanswered, the
 * "Waiting for …" updates that tell of the others' turns to answer don't replace it.
 */
const heldOpen = (feedback: Feedback | null | undefined) =>
  feedback?.mode === 'QUESTION' && !feedback.answered && feedback.options?.['archmage.simultaneous'] === true;

/** Modal-style choices layered over the table (never covering it fully). */
export type GameDialog =
  | { kind: 'ability'; messageId: number; message: string; choices: [string, string][] }
  | { kind: 'choice'; messageId: number; choice: ChoiceData }
  | { kind: 'pile'; messageId: number; message: string; pile1: CardsView; pile2: CardsView }
  | { kind: 'amount'; messageId: number; message: string; min: number; max: number }
  | {
      kind: 'multiAmount';
      messageId: number;
      messages: { message: string; min: number; max: number; defaultValue: number }[];
      min: number;
      max: number;
      options: Record<string, unknown>;
    }
  | { kind: 'targetCards'; messageId: number; message: string; cards: CardsView; required: boolean };

export interface LogEntry {
  id: number;
  time: string | null;
  turnInfo: string | null;
  username: string | null;
  message: string;
  type: string;
  color: string | null;
  /** the player a game line is about (see logActor); absent on chat */
  actor?: LogActor | null;
  /** a note (appendNote) the user has dismissed from the notifications: read in the log only */
  closed?: boolean;
}

export interface GameSession {
  gameId: string;
  /** null when watching or replaying */
  playerId: string | null;
  tableId: string | null;
  parentTableId: string | null;
  chatId: string | null;
  mode: 'play' | 'watch' | 'replay';
  messageId: number;
  /** whether opponentHands was non-empty on the last view (you control another player's turn, e.g. Mindslaver) */
  controlsOtherHand?: boolean;
  game: GameView | null;
  showPlayable: boolean;
  options: Record<string, unknown> | null;
  targets: string[] | null;
  feedback: Feedback | null;
  dialog: GameDialog | null;
  over: { message: string; options: Record<string, unknown> | null } | null;
}

interface GamesState {
  games: Record<string, GameSession>;
  /**
   * gameId → its log and chat, apart from the session: a new line never replaces the session, so nothing drawn from
   * the game state (highlighting, the boards) is redone for it. A game's entry exists once its chat has started.
   */
  logs: Record<string, LogEntry[]>;
  /** chatId → gameId, to route CHATMESSAGE into a game's log */
  chatToGame: Record<string, string>;
}

interface GamesActions {
  open: (gameId: string, init: Partial<GameSession> & Pick<GameSession, 'mode'>) => void;
  close: (gameId: string) => void;
  setChat: (gameId: string, chatId: string) => void;
  clearDialog: (gameId: string) => void;
  /** an answer to the current question was sent */
  markAnswered: (gameId: string) => void;
  /** the client answered the prompt itself (a remembered answer): it reads `text` until the game moves on */
  answeredFor: (gameId: string, text: string) => void;
  handle: (payload: CallbackPayload) => void;
  appendChat: (chatId: string, message: ChatMessage) => boolean;
  /**
   * a line of our own in a game's log: a message the server sent only you (GAME_INFORM_PERSONAL) or to everyone
   * (SERVER_MESSAGE), read there instead of in a box; `turn` the game's turn when it came
   */
  appendNote: (gameId: string, type: NoteType, message: string, turn?: number | null) => void;
  /** a note dismissed: it leaves the notifications (it stays in the log) */
  closeNote: (gameId: string, id: number) => void;
}

/** the log's own lines (not the server's chat types): a game message for you alone, a server message */
export type NoteType = 'PERSONAL' | 'SERVER';

/** SHOW_USERMESSAGE titles that answer your request to see a hand (GameController.requestPermissionToSeeHandCards) */
const HAND_REQUEST_TITLE = 'Request to show hand cards';

/**
 * Archmage: a message box from the server (SHOW_USERMESSAGE). An answer to your request to see a hand ("does not
 * allow", "can already see") goes to the notifications of the game on screen, where the request was made, marked
 * with the game's turn as the game's own messages for you are; anything else, or with no game on screen, is a box as
 * before.
 */
export function showUserMessage(title: string, message: string): void {
  const app = useApp.getState();
  const gameId = app.requestsInChat;
  const games = useGames.getState();
  const text = tidyServerText(message);
  if (title === HAND_REQUEST_TITLE && gameId && (games.games[gameId] || games.logs[gameId])) {
    // the game's turn, else the log's latest (a table whose view hasn't come yet)
    const latest = games.logs[gameId]?.findLast((e) => e.turnInfo)?.turnInfo;
    const turn = games.games[gameId]?.game?.turn ?? (latest ? Number(latest.replace(/^T/, '')) : null);
    games.appendNote(gameId, 'PERSONAL', text, turn);
  } else app.showMessage(tidyServerText(title), text);
}

/**
 * Archmage: the note when another player's hand starts coming with the game (GameView.watchedHands): they accepted your
 * request to see it (an AI always does). The server says nothing of it; the old client only showed the hand.
 */
export const handShownNote = (name: string) =>
  `<b>${name}</b> let you see their hand: it is in the Zones tab.`;

let logId = 1;

/** a log's first line is the client's own: the hotkeys and chat commands (createChatStartMessage) */
/** the logs with one entry added to a game's (its first after the start line; the last 1000 kept) */
function withEntry(
  logs: Record<string, LogEntry[]>,
  gameId: string,
  entry: Omit<LogEntry, 'id'>,
): Record<string, LogEntry[]> {
  const log = logs[gameId];
  return { ...logs, [gameId]: [...(log ?? []).slice(-999), ...startLine(log), { id: logId++, ...entry }] };
}

function startLine(log: LogEntry[] | undefined): LogEntry[] {
  if (log) return [];
  return [
    {
      id: logId++,
      time: null,
      turnInfo: null,
      username: '',
      message: chatStartMessage(),
      type: 'USER_INFO',
      color: 'BLUE',
      actor: null,
    },
  ];
}

function newSession(gameId: string, init: Partial<GameSession> & Pick<GameSession, 'mode'>): GameSession {
  return {
    gameId,
    playerId: null,
    tableId: null,
    parentTableId: null,
    chatId: null,
    messageId: 0,
    game: null,
    showPlayable: false,
    options: null,
    targets: null,
    feedback: null,
    dialog: null,
    over: null,
    ...init,
  };
}

/**
 * prepareFeedback(needFeedback = true): if this game isn't what the player is looking at 100 ms later (another
 * window, tab or screen), a sound says it needs them (HelperPanel's needFeedbackTimer).
 */
function feedbackNeeded(gameId: string) {
  setTimeout(() => {
    // answered already (a remembered answer): nothing needs them
    if (useGames.getState().games[gameId]?.feedback?.answered) return;
    const route = useApp.getState().route;
    const looking =
      typeof document !== 'undefined' &&
      !document.hidden &&
      document.hasFocus() &&
      route.screen === 'game' &&
      route.gameId === gameId;
    if (!looking) playSound('feedbackNeeded');
  }, 100);
}

/** the game chat's start message, with the keys as configured now */
function chatStartMessage(): string {
  const k = (id: HotkeyId) => `<b>${hotkeyText(id)}</b>`;
  return [
    'HOTKEYS:',
    `<b>Hold ${hotkeyText('zoomPreview')}</b> - enlarge the card under the pointer`,
    `${k('pinPreview')} - pin the card preview (it stays open), or unpin it`,
    `${k('flipPreview')} - turn the card preview to the card's other side`,
    `${k('confirm')} - Confirm "Ok", "Yes" or "Done" button`,
    `${k('nextTurn')} - Skip current turn but stop on declare attackers/blockers and something on the stack`,
    `${k('endStep')} - Skip to next end step but stop on declare attackers/blockers and something on the stack`,
    `${k('mainStep')} - Skip to next main phase but stop on declare attackers/blockers and something on the stack`,
    `${k('yourTurn')} - Skip everything until your next turn`,
    `${k('priorEnd')} - Skip everything until the end step just prior to your turn`,
    `${k('skipStack')} - Skip until the stack is resolved`,
    `${k('cancelSkip')} - Undo the skips above`,
    `${k('switchChat')} - Switch in/out to chat text field`,
    `${k('foldHand')} / ${k('foldBoard')} - fold your hand / your battlefield`,
    `${k('pass')} - pass priority, ${k('undo')} - undo, ${k('holdPriority')} - hold priority`,
    '',
    'CHAT COMMANDS:',
    "<b>/h username </b> - show player's stats (history)",
    '<b>/w username message</b> - send private message to player (whisper)',
    '<b>/pings</b> - show players and watchers ping',
    '<b>/fix</b> - fix frozen game',
    '<b>[[card name]]</b> - insert card with popup info',
  ].join('<br/>');
}

/**
 * `next`, with every part that deep-equals the same part of `prev` replaced by `prev`'s own object, so unchanged cards
 * and players keep their identity from one GameView to the next (and memoised views can skip them). The result
 * equals `next` exactly.
 */
export function shareEqual<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next;
  if (Array.isArray(prev) && Array.isArray(next)) {
    let same = prev.length === next.length;
    const out = next.map((value: unknown, i) => {
      const shared = shareEqual(prev[i], value);
      if (shared !== prev[i]) same = false;
      return shared;
    });
    return (same ? prev : out) as T;
  }
  if (isPlainObject(prev) && isPlainObject(next)) {
    const keys = Object.keys(next);
    let same = keys.length === Object.keys(prev).length;
    const out: Record<string, unknown> = {};
    for (const key of keys) {
      const shared = shareEqual(prev[key], next[key]);
      if (shared !== prev[key] || !(key in prev)) same = false;
      out[key] = shared;
    }
    return (same ? prev : out) as T;
  }
  return next;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  return proto === Object.prototype || proto === null;
}

const HIDDEN_BY_UPDATE = new Set<GameDialog['kind']>(['targetCards', 'pile', 'ability']);

/**
 * A new GameView shares every unchanged part with the last one (shareEqual), but is always a new object itself:
 * whatever follows each view from the server (the optimistic skip state ending, zone windows syncing) still sees one.
 */
function sharedView(prev: GameView | null, next: GameView): GameView {
  const shared = shareEqual(prev, next);
  return shared === prev ? { ...shared } : shared;
}

const EMPTY_LOG: LogEntry[] = [];

/** A game's log and chat lines (empty until its chat starts). */
export function useGameLog(gameId: string): LogEntry[] {
  return useGames((s) => s.logs[gameId] ?? EMPTY_LOG);
}

export const useGames = create<GamesState & GamesActions>()((set, get) => {
  const patch = (gameId: string, update: (game: GameSession) => Partial<GameSession>) =>
    set((state) => {
      const game = state.games[gameId];
      if (!game) return state;
      return { games: { ...state.games, [gameId]: { ...game, ...update(game) } } };
    });

  /** keepLastGameData: replace all state fields with what this callback carried. */
  const keep = (
    gameId: string,
    messageId: number,
    game: GameView | null | undefined,
    showPlayable: boolean,
    options: Record<string, unknown> | null,
    targets: string[] | null,
    extra: Partial<GameSession> = {},
  ) => {
    // gaining or losing another player's hand is announced in a modal box, as GamePanel.updateGame did
    const before = get().games[gameId];
    let controlsOtherHand = before?.controlsOtherHand ?? false;
    if (before?.playerId && game) {
      const now = Object.keys(game.opponentHands ?? {}).length > 0;
      if (now !== controlsOtherHand)
        useApp
          .getState()
          .showMessage(
            'Message',
            now
              ? "You control other player's turn.\nUse the hand tabs to switch between cards in different hands."
              : "You lost control on other player's turn.",
          );
      controlsOtherHand = now;
    }
    // another player's hand you may now see: they accepted your request (a note for you, in the notifications)
    if (before?.game && game)
      for (const name of Object.keys(game.watchedHands ?? {}))
        if (!before.game.watchedHands?.[name])
          get().appendNote(gameId, 'PERSONAL', handShownNote(name), game.turn);
    // the panels' sounds as they redrew: combat, taps, permanents entering and creatures leaving
    if (before && game) for (const sound of gameSounds(before.game, game)) playSound(sound);
    patch(gameId, (current) => ({
      messageId,
      controlsOtherHand,
      game: game ? sharedView(current.game, game) : current.game,
      showPlayable,
      options,
      targets,
      // updateGame() → hideAll() closes the pick-target and pick-pile dialogs and the ability picker on every view
      // (§2.2, G5); a callback that opens one sets it again through `extra`
      dialog: current.dialog && HIDDEN_BY_UPDATE.has(current.dialog.kind) ? null : current.dialog,
      ...extra,
    }));
  };

  return {
    games: {},
    logs: {},
    chatToGame: {},
    open: (gameId, init) =>
      set((state) => ({ games: { ...state.games, [gameId]: newSession(gameId, init) } })),
    close: (gameId) => {
      set((state) => {
        const { [gameId]: closed, ...games } = state.games;
        const { [gameId]: _log, ...logs } = state.logs;
        const chatToGame = { ...state.chatToGame };
        if (closed?.chatId) delete chatToGame[closed.chatId];
        return { games, logs, chatToGame };
      });
      // the bridge stops forwarding the game's events
      void bridgeApi('closeGame', gameId).catch(() => undefined);
    },
    setChat: (gameId, chatId) => {
      patch(gameId, () => ({ chatId }));
      set((state) => ({ chatToGame: { ...state.chatToGame, [chatId]: gameId } }));
    },
    clearDialog: (gameId) => patch(gameId, () => ({ dialog: null })),
    appendChat: (chatId, message) => {
      const gameId = get().chatToGame[chatId];
      if (!gameId) return false;
      set((state) => {
        const game = state.games[gameId];
        if (!game) return state;
        return {
          logs: withEntry(state.logs, gameId, {
            time: message.time,
            turnInfo: message.turnInfo,
            username: message.username,
            message: message.message,
            type: String(message.messageType),
            color: message.color ? String(message.color) : null,
            actor:
              String(message.messageType) === 'GAME' ? logActor(gameId, game.game, message.message) : null,
          }),
        };
      });
      return true;
    },
    markAnswered: (gameId) => {
      if (get().games[gameId]?.feedback)
        patch(gameId, (current) => ({
          feedback: current.feedback && { ...current.feedback, answered: true },
        }));
    },
    answeredFor: (gameId, text) =>
      patch(gameId, (current) => ({
        feedback: {
          mode: 'INFORM',
          message: text,
          messageId: current.dialog?.messageId ?? current.feedback?.messageId ?? current.messageId,
          answered: true,
        },
        dialog: null,
      })),
    closeNote: (gameId, id) =>
      set((state) => {
        const log = state.logs[gameId];
        if (!log) return state;
        return {
          logs: { ...state.logs, [gameId]: log.map((e) => (e.id === id ? { ...e, closed: true } : e)) },
        };
      }),
    appendNote: (gameId, type, message, turn) =>
      set((state) =>
        // a game that is open (its log kept)
        state.games[gameId] || state.logs[gameId]
          ? {
              logs: withEntry(state.logs, gameId, {
                time: new Date().toISOString(),
                turnInfo: turn ? `T${turn}` : null,
                username: null,
                message,
                type,
                color: null,
                actor: null,
              }),
            }
          : state,
      ),
    handle: (payload) => {
      const id = payload.objectId;
      if (!get().games[id]) return;
      const msgId = payload.messageId;
      switch (payload.method) {
        case 'GAME_INIT':
        case 'REPLAY_INIT':
          keep(id, msgId, payload.data, false, null, null);
          return;
        case 'GAME_UPDATE':
          keep(id, msgId, payload.data, true, null, null);
          return;
        case 'REPLAY_UPDATE':
          keep(id, msgId, payload.data, false, null, null);
          return;
        case 'GAME_UPDATE_AND_INFORM': {
          const m = payload.data;
          keep(
            id,
            msgId,
            m.gameView,
            false,
            null,
            null,
            heldOpen(get().games[id]?.feedback)
              ? {}
              : {
                  feedback: {
                    mode: 'INFORM',
                    message: m.message,
                    messageId: msgId,
                    special: !!m.gameView?.special,
                  },
                },
          );
          return;
        }
        case 'GAME_INFORM_PERSONAL':
          // a line in the game's log, marked as yours alone (the old client's JOptionPane box): it neither replaces a
          // pending choice nor is wiped by the next prompt (§2.1, G23); the GameView only gives the turn
          get().appendNote(id, 'PERSONAL', payload.data.message, payload.data.gameView?.turn);
          return;
        case 'GAME_ASK': {
          const m = payload.data;
          feedbackNeeded(id);
          keep(id, msgId, m.gameView, false, m.options ?? null, null, {
            // ask passes special = false (§2.3)
            feedback: {
              mode: 'QUESTION',
              message: m.message,
              messageId: msgId,
              options: m.options,
              special: false,
            },
          });
          return;
        }
        case 'GAME_TARGET': {
          const m = payload.data;
          feedbackNeeded(id);
          const cards = m.cardsView1 && Object.keys(m.cardsView1).length > 0 ? m.cardsView1 : null;
          keep(id, msgId, m.gameView, false, m.options ?? null, m.targets ?? [], {
            feedback: {
              mode: m.flag ? 'INFORM' : 'CANCEL',
              message: m.message,
              messageId: msgId,
              required: m.flag,
              options: m.options,
              special: !!m.gameView?.special,
            },
            dialog: cards
              ? { kind: 'targetCards', messageId: msgId, message: m.message, cards, required: m.flag }
              : null,
          });
          return;
        }
        case 'GAME_SELECT': {
          const m = payload.data;
          feedbackNeeded(id);
          keep(id, msgId, m.gameView, true, m.options ?? null, null, {
            feedback: {
              mode: 'SELECT',
              message: m.message,
              messageId: msgId,
              options: m.options,
              special: !!m.gameView?.special,
            },
            dialog: null,
          });
          return;
        }
        case 'GAME_PLAY_MANA': {
          const m = payload.data;
          feedbackNeeded(id);
          keep(id, msgId, m.gameView, true, m.options ?? null, null, {
            feedback: {
              mode: 'CANCEL',
              message: m.message,
              messageId: msgId,
              options: m.options,
              special: !!m.gameView?.special,
            },
          });
          return;
        }
        case 'GAME_PLAY_XMANA': {
          const m = payload.data;
          feedbackNeeded(id);
          keep(id, msgId, m.gameView, true, m.options ?? null, null, {
            feedback: {
              mode: 'CONFIRM',
              message: m.message,
              messageId: msgId,
              options: m.options,
              special: !!m.gameView?.special,
            },
          });
          return;
        }
        case 'GAME_CHOOSE_ABILITY': {
          const v = payload.data as AbilityPickerView;
          keep(id, msgId, v.gameView, false, null, null, {
            dialog: {
              kind: 'ability',
              messageId: msgId,
              message: v.message,
              choices: Object.entries(v.choices ?? {}),
            },
          });
          return;
        }
        case 'GAME_CHOOSE_PILE': {
          const m = payload.data;
          keep(id, msgId, m.gameView, false, null, null, {
            dialog: {
              kind: 'pile',
              messageId: msgId,
              message: m.message,
              pile1: m.cardsView1,
              pile2: m.cardsView2,
            },
          });
          return;
        }
        case 'GAME_CHOOSE_CHOICE': {
          const m = payload.data;
          keep(id, msgId, m.gameView, false, m.options ?? null, null, {
            dialog: { kind: 'choice', messageId: msgId, choice: m.choice as unknown as ChoiceData },
          });
          return;
        }
        case 'GAME_GET_AMOUNT': {
          const m = payload.data;
          keep(id, msgId, m.gameView, false, m.options ?? null, null, {
            dialog: { kind: 'amount', messageId: msgId, message: m.message, min: m.min, max: m.max },
          });
          return;
        }
        case 'GAME_GET_MULTI_AMOUNT': {
          const m = payload.data;
          keep(id, msgId, m.gameView, false, m.options ?? null, null, {
            dialog: {
              kind: 'multiAmount',
              messageId: msgId,
              messages: (m.messages ?? []) as unknown as {
                message: string;
                min: number;
                max: number;
                defaultValue: number;
              }[],
              min: m.min,
              max: m.max,
              options: (m.options ?? {}) as Record<string, unknown>,
            },
          });
          return;
        }
        case 'GAME_OVER': {
          const m = payload.data as GameClientMessage;
          keep(id, msgId, m.gameView, false, m.options ?? null, null, {
            feedback: { mode: 'END', message: m.message, messageId: msgId, options: m.options },
            over: { message: m.message, options: (m.options ?? null) as Record<string, unknown> | null },
            dialog: null,
          });
          return;
        }
        case 'REPLAY_DONE':
          patch(id, () => ({
            feedback: { mode: 'END', message: payload.data, messageId: msgId },
            over: { message: payload.data, options: null },
          }));
          return;
        default:
          return;
      }
    },
  };
});
