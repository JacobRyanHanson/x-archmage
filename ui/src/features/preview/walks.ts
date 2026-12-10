/**
 * Walk-throughs: a tour stop that plays on as you answer it, the way a game would, so what follows a choice can be
 * checked too. The preview's answers come here instead of going to a server (actions.setPreviewSink).
 */
import { create } from 'zustand';

/** how far the walk on `screen` has gone, and what was answered on the way */
export const usePreviewWalk = create<{ screen: string; step: number; picks: string[] }>(() => ({
  screen: '',
  step: 0,
  picks: [],
}));

/** the ids a walk's answers are recognised by */
export const CAVERN_ID = 'walk-cavern-of-souls';
export const CAVERN_COLORLESS = 'walk-cavern-mana-c';
export const CAVERN_ANY = 'walk-cavern-mana-any';

const advance = (step: number, pick?: string) =>
  usePreviewWalk.setState((w) => ({ step, picks: pick == null ? w.picks : [...w.picks, pick] }));

/**
 * Cavern of Souls (stop "dlg-type"): 0 choose a creature type → 1 the Cavern on the battlefield, naming it; click it
 * → 2 which mana ability → 3 (any colour) which colour → 4 the mana in your pool. Cancel steps back.
 */
function cavern(method: string, value: unknown) {
  const { step } = usePreviewWalk.getState();
  if (step === 0 && method === 'sendPlayerString' && typeof value === 'string') advance(1, value);
  else if (step === 1 && method === 'sendPlayerUUID' && value === CAVERN_ID) advance(2);
  else if (step === 2 && method === 'sendPlayerUUID' && value === CAVERN_ANY) advance(3);
  else if (step === 2 && method === 'sendPlayerUUID' && value === CAVERN_COLORLESS) advance(4, 'Colorless');
  else if (step === 2 && method === 'sendPlayerBoolean') advance(1);
  else if (step === 3 && method === 'sendPlayerString' && typeof value === 'string') advance(4, value);
}

/**
 * A land search (stop "game-long"): 0 search? → 1 your library, pick up to two basic lands (a click picks or takes
 * back), Done → 2 the two revealed, pick the one to put onto the battlefield tapped → 3 one in play, one in hand.
 * No, or Done with none picked → 4 nothing found. Picks: the lands found, then the one put into play.
 */
function landSearch(method: string, value: unknown) {
  const { step, picks } = usePreviewWalk.getState();
  if (step === 0 && method === 'sendPlayerBoolean') advance(value ? 1 : 4);
  else if (step === 1 && method === 'sendPlayerUUID' && typeof value === 'string')
    usePreviewWalk.setState({
      picks: picks.includes(value)
        ? picks.filter((p) => p !== value)
        : picks.length < 2
          ? [...picks, value]
          : picks,
    });
  else if (step === 1 && method === 'sendPlayerBoolean')
    // one land found goes straight onto the battlefield; two ask which
    advance(picks.length === 2 ? 2 : picks.length === 1 ? 3 : 4, picks.length === 1 ? picks[0] : undefined);
  else if (step === 2 && method === 'sendPlayerUUID' && typeof value === 'string' && picks.includes(value))
    advance(3, value);
}

/**
 * The lands of stop "game-tap": a click taps one for its mana (picks: the tapped ones); Undo untaps every land tapped
 * since the first, as the server's undo restores the game to before that first mana ability (GameImpl.undo).
 */
export const TAP_PREFIX = 'walk-tap-';
function tapLands(method: string, value: unknown) {
  if (method === 'sendPlayerAction' && value === 'UNDO') return usePreviewWalk.setState({ picks: [] });
  if (method !== 'sendPlayerUUID' || typeof value !== 'string' || !value.startsWith(TAP_PREFIX)) return;
  usePreviewWalk.setState(({ picks }) => ({ picks: picks.includes(value) ? picks : [...picks, value] }));
}

const WALKS: Record<string, (method: string, value: unknown) => void> = {
  'game-tap': tapLands,
  'game-stacks': tapLands,
  'dlg-type': cavern,
  'game-long': landSearch,
};

/**
 * Every other game stop: a click on one of your untapped lands taps it, as in a game (picks: `land:<its place among
 * your permanents>`, the stop's cards being made anew with new ids on each change); Undo untaps them.
 */
export const LAND_PICK = 'land:';
function tapAnyLand(method: string, value: unknown, placeOf: (id: string) => number) {
  if (method === 'sendPlayerAction' && value === 'UNDO') return usePreviewWalk.setState({ picks: [] });
  if (method !== 'sendPlayerUUID' || typeof value !== 'string') return;
  const place = placeOf(value);
  if (place < 0) return;
  const pick = `${LAND_PICK}${place}`;
  usePreviewWalk.setState(({ picks }) => ({ picks: picks.includes(pick) ? picks : [...picks, pick] }));
}

/**
 * an answer from the preview: [gameId, value] as the server would get it, or a player action. `placeOf`: where an
 * untapped land of yours is among your permanents (-1: not one), for the stops without a walk of their own.
 */
export function previewAnswer(
  screen: string,
  method: string,
  args: unknown[],
  placeOf: (id: string) => number,
) {
  // a player action is sent as (action, game id, data): the action is what a walk goes by
  const value = method === 'sendPlayerAction' ? args[0] : args[1];
  const walk = WALKS[screen];
  if (walk) walk(method, value);
  else tapAnyLand(method, value, placeOf);
}
