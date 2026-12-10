/**
 * Every in-game message the UI sends. These map 1:1 onto the SessionImpl calls the old client made
 * (docs/spec/game-client-behavior.md §3–§5), so the server sees identical traffic.
 */
import { errorMessage, javaValue, session } from '@/bridge/client';
import type { PlayerAction } from '@/bridge/types';
import { useApp } from '@/state/app';
import { useGames } from '@/state/games';
import { recordAnswer } from './remember';

export type ManaType = 'WHITE' | 'BLUE' | 'BLACK' | 'RED' | 'GREEN' | 'COLORLESS';

function report(error: unknown): void {
  useApp.getState().notify({
    tone: 'danger',
    title: 'The server did not accept that action',
    body: errorMessage(error),
  });
}

/**
 * previews only (setPreviewSink): answers go to the preview's walk-through, not to a server; never set in a game. Kept
 * across a dev hot reload of this file (else the preview's answers would go to the server until it is reopened).
 */
let previewSink: ((method: string, args: unknown[]) => void) | null =
  import.meta.hot?.data.previewSink ?? null;
export const setPreviewSink = (sink: typeof previewSink) => {
  previewSink = sink;
  if (import.meta.hot) import.meta.hot.data.previewSink = sink;
};
/** a preview's page: its answers never reach the server, sink or not */
const inPreview = () => typeof location !== 'undefined' && location.hash.startsWith('#/preview');

const send = (method: string, ...args: unknown[]) => {
  // an answer to the current question (the sendPlayer* calls, the game id first); remembered when "Remember" is on
  if (method.startsWith('sendPlayer')) {
    if (method !== 'sendPlayerAction') recordAnswer(args[0] as string, method, args[1]);
    useGames.getState().markAnswered(args[0] as string);
  }
  if (previewSink) previewSink(method, args);
  else if (!inPreview()) void session(method, ...args).catch(report);
};

/** A card, permanent, stack object, player or ability id (or null, which makes the server re-ask). */
export const sendUUID = (gameId: string, id: string | null) => send('sendPlayerUUID', gameId, id);
export const sendBoolean = (gameId: string, value: boolean) => send('sendPlayerBoolean', gameId, value);
export const sendInteger = (gameId: string, value: number) => send('sendPlayerInteger', gameId, value);
export const sendString = (gameId: string, value: string | null) => send('sendPlayerString', gameId, value);
export const sendManaType = (gameId: string, panelPlayerId: string, type: ManaType) =>
  send('sendPlayerManaType', gameId, panelPlayerId, type);

/**
 * PlayerAction data is a Java Object on the server, which checks the runtime type: rollback wants an Integer,
 * hand/rollback permissions and trigger order a UUID, auto-answers and name-order a String.
 */
export type ActionData = { uuid: string } | { int: number } | { string: string } | null;

export function playerAction(gameId: string, action: PlayerAction, data: ActionData = null): void {
  let value: unknown = null;
  if (data && 'uuid' in data) value = javaValue.uuid(data.uuid);
  else if (data && 'int' in data) value = javaValue.int(data.int);
  else if (data && 'string' in data) value = javaValue.string(data.string);
  send('sendPlayerAction', action, gameId, value);
}

export const quitMatch = (gameId: string) => send('quitMatch', gameId);
export const stopWatching = (gameId: string) => send('stopWatching', gameId);
export const stopReplay = (gameId: string) => send('stopReplay', gameId);
export const nextPlay = (gameId: string) => send('nextPlay', gameId);
export const previousPlay = (gameId: string) => send('previousPlay', gameId);
export const skipForward = (gameId: string, moves: number) => send('skipForward', gameId, moves);

/** Click semantics shared by every card surface (§3): abilities on the stack/trigger order send the ability id. */
export function clickIdOf(card: {
  id: string;
  isAbility?: boolean;
  ability?: { id: string } | null;
}): string {
  return card.isAbility && card.ability ? card.ability.id : card.id;
}
