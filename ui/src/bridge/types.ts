/**
 * Bridge protocol types. Engine view shapes come from `generated.ts` (derived from the Java sources);
 * this file adds the envelope types and the few polymorphic objects Gson serializes by runtime type.
 */
import type {
  AbilityPickerView,
  ChatMessage,
  ChoiceImpl,
  DraftClientMessage,
  GameClientMessage,
  GameEndView,
  GameView,
  TableClientMessage,
  UserRequestMessage,
} from './generated';

export type * from './generated';

/** Every server callback method (mage.interfaces.callback.ClientCallbackMethod). */
export type CallbackMethod =
  | 'CHATMESSAGE'
  | 'SHOW_USERMESSAGE'
  | 'SERVER_MESSAGE'
  | 'JOINED_TABLE'
  | 'START_TOURNAMENT'
  | 'TOURNAMENT_INIT'
  | 'TOURNAMENT_UPDATE'
  | 'TOURNAMENT_OVER'
  | 'START_DRAFT'
  | 'SIDEBOARD'
  | 'CONSTRUCT'
  | 'DRAFT_OVER'
  | 'DRAFT_INIT'
  | 'DRAFT_PICK'
  | 'DRAFT_UPDATE'
  | 'SHOW_TOURNAMENT'
  | 'WATCHGAME'
  | 'VIEW_LIMITED_DECK'
  | 'VIEW_SIDEBOARD'
  | 'USER_REQUEST_DIALOG'
  | 'START_GAME'
  | 'GAME_INIT'
  | 'GAME_UPDATE_AND_INFORM'
  | 'GAME_INFORM_PERSONAL'
  | 'GAME_ERROR'
  | 'GAME_UPDATE'
  | 'GAME_TARGET'
  | 'GAME_CHOOSE_ABILITY'
  | 'GAME_CHOOSE_PILE'
  | 'GAME_CHOOSE_CHOICE'
  | 'GAME_ASK'
  | 'GAME_SELECT'
  | 'GAME_PLAY_MANA'
  | 'GAME_PLAY_XMANA'
  | 'GAME_GET_AMOUNT'
  | 'GAME_GET_MULTI_AMOUNT'
  | 'GAME_OVER'
  | 'END_GAME_INFO'
  | 'REPLAY_GAME'
  | 'REPLAY_INIT'
  | 'REPLAY_UPDATE'
  | 'REPLAY_DONE';

/** Payload type per callback method, as sent by mage.server (see CallbackClientImpl in the old client). */
export interface CallbackData {
  CHATMESSAGE: ChatMessage;
  SHOW_USERMESSAGE: string[];
  SERVER_MESSAGE: ChatMessage | null;
  JOINED_TABLE: TableClientMessage;
  START_TOURNAMENT: TableClientMessage;
  TOURNAMENT_INIT: unknown;
  TOURNAMENT_UPDATE: unknown;
  TOURNAMENT_OVER: unknown;
  START_DRAFT: TableClientMessage;
  SIDEBOARD: TableClientMessage;
  CONSTRUCT: TableClientMessage;
  DRAFT_OVER: unknown;
  DRAFT_INIT: DraftClientMessage;
  DRAFT_PICK: DraftClientMessage;
  DRAFT_UPDATE: DraftClientMessage;
  SHOW_TOURNAMENT: TableClientMessage;
  WATCHGAME: TableClientMessage;
  VIEW_LIMITED_DECK: TableClientMessage;
  VIEW_SIDEBOARD: TableClientMessage;
  USER_REQUEST_DIALOG: UserRequestMessage;
  START_GAME: TableClientMessage;
  GAME_INIT: GameView;
  GAME_UPDATE_AND_INFORM: GameClientMessage;
  GAME_INFORM_PERSONAL: GameClientMessage;
  GAME_ERROR: string | null;
  GAME_UPDATE: GameView;
  GAME_TARGET: GameClientMessage;
  GAME_CHOOSE_ABILITY: AbilityPickerView;
  GAME_CHOOSE_PILE: GameClientMessage;
  GAME_CHOOSE_CHOICE: GameClientMessage;
  GAME_ASK: GameClientMessage;
  GAME_SELECT: GameClientMessage;
  GAME_PLAY_MANA: GameClientMessage;
  GAME_PLAY_XMANA: GameClientMessage;
  GAME_GET_AMOUNT: GameClientMessage;
  GAME_GET_MULTI_AMOUNT: GameClientMessage;
  GAME_OVER: GameClientMessage;
  END_GAME_INFO: GameEndView;
  REPLAY_GAME: unknown;
  REPLAY_INIT: GameView;
  REPLAY_UPDATE: GameView;
  REPLAY_DONE: string;
}

export type CallbackPayload = {
  [M in CallbackMethod]: { method: M; messageId: number; objectId: string; data: CallbackData[M] };
}[CallbackMethod];

export type CallbackEvent = { type: 'callback'; payload: CallbackPayload };

export type BridgeEvent =
  | CallbackEvent
  | { type: 'connected'; payload: { message: string } }
  | { type: 'disconnected'; payload: { askToReconnect: boolean; keepMySessionActive: boolean } }
  | { type: 'message'; payload: { title: string; message: string } };

/** Data the bridge pushes for a watched topic (Feeds.java), only when it changed. */
export type FeedEvent = { type: 'feed'; payload: { topic: string; data: unknown } };
/** Hosting a server on this computer (archmage.bridge.host.HostService): where it is in starting or stopping. */
export type HostPhase = 'idle' | 'starting' | 'preparingCards' | 'running' | 'stopping' | 'failed';
/** One step of hosting (the server, the router's port forwarding, the firewall): how it went. */
export type HostStepState = 'idle' | 'working' | 'ok' | 'warning' | 'error' | 'skipped';
export interface HostStep {
  state: HostStepState;
  /** what happened, in plain words */
  message: string;
}
/** HostService.status(), and the payload of each `hostStatus` event. */
export interface HostStatus {
  phase: HostPhase;
  /** a one-line summary of the phase */
  message: string;
  server: HostStep;
  router: HostStep;
  firewall: HostStep;
  /** this computer's addresses on its home networks, the router's network first */
  lanAddresses: string[];
  /** the router's internet address, when it told it */
  externalAddress: string | null;
  /** the ports are forwarded and the internet address is a public one: friends elsewhere can use it */
  internetReady: boolean;
  /** the port players connect to */
  port: number;
  /** the callback port the server also needs open */
  secondaryPort: number;
  /** what to do about a problem, in plain words; paragraphs separated by a blank line */
  advice: string | null;
  /** the server's log file, for a failure */
  logFile: string | null;
}
/** HostService.start's options; a missing port takes the last one used (17171 and 17179 at first). */
export interface HostOptions {
  port?: number;
  secondaryPort?: number;
}

/** What the app's updater is doing (bridge update.UpdateStatus.State). */
export type UpdateState =
  | 'OFF'
  | 'CHECKING'
  | 'UP_TO_DATE'
  /** a newer release is ready, but this computer's hosted server runs: stop it and update, or not now */
  | 'HOSTING'
  | 'DOWNLOADING'
  | 'INSTALLING'
  | 'RESTARTING'
  | 'SKIPPED'
  | 'FAILED';
/** Updater.status(), and the payload of each `updateStatus` event; a missing field is unknown. */
export interface UpdateStatus {
  state: UpdateState;
  /** the installed version (1.2.4) */
  current?: string | null;
  /** the latest release's version, once known */
  latest?: string | null;
  /** bytes of the download received, and its size (0 when unknown) */
  received: number;
  total: number;
  /** what went wrong, in plain words (FAILED) */
  message?: string | null;
  /** the release's page: its notes and a manual download */
  releaseUrl?: string | null;
}

/** Every event the bridge sends: the session's and the bridge's own. */
export type ClientEvent =
  | BridgeEvent
  | FeedEvent
  | { type: 'cardDatabaseReady'; payload: null }
  | { type: 'hostStatus'; payload: HostStatus }
  | { type: 'updateStatus'; payload: UpdateStatus };

/** A Choice as the bridge sends it: ChoiceImpl plus keyChoicesOrder, the server's key order (see archmage.bridge.Json). */
export type ChoiceData = ChoiceImpl & { keyChoicesOrder: string[] };
