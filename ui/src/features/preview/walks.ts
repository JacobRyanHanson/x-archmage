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

/** the lands of stop "game-tap": a click taps one, or untaps it again (picks: the tapped ones) */
export const TAP_PREFIX = 'walk-tap-';
function tapLands(method: string, value: unknown) {
  if (method !== 'sendPlayerUUID' || typeof value !== 'string' || !value.startsWith(TAP_PREFIX)) return;
  usePreviewWalk.setState(({ picks }) => ({
    picks: picks.includes(value) ? picks.filter((p) => p !== value) : [...picks, value],
  }));
}

const WALKS: Record<string, (method: string, value: unknown) => void> = {
  'game-tap': tapLands,
  'dlg-type': cavern,
  'game-long': landSearch,
};

/** an answer from the preview: [gameId, value] as the server would get it */
export function previewAnswer(screen: string, method: string, args: unknown[]) {
  WALKS[screen]?.(method, args[1]);
}
