import { create } from 'zustand';
import type { GameDialog } from '@/state/games';
import { splitMessage } from './dialogText';
import { CHOOSE_OPTION_CANCEL_ID, CHOOSE_OPTION_DONE_ID } from './model';

/** "Choose mode (selected 1 of 2, min 2)": a modal spell's modes, one at a time, with how many are chosen so far */
export const MODES = /^Choose mode \(selected (\d+) of/;

/** a mode as the server numbered it in the list ("2. Target player discards a card") */
export interface ModePick {
  number: number | null;
  text: string;
}

/** the modes this client chose for the spell being cast, for the next mode choice to show (the server doesn't) */
export const useModePicks = create<{ picks: { of: string | null; modes: ModePick[] } | null }>(() => ({
  picks: null,
}));

/**
 * An ability or mode option as the server writes it, "2. (selected 1x) Draw a card": its number (the key that picks it),
 * how often it is chosen so far (a mode that may be chosen again), and its own text.
 */
export function parseOption(raw: string): { number: number | null; times: number | undefined; text: string } {
  const n = /^(\d+)\.\s*/.exec(raw);
  const rest = n ? raw.slice(n[0].length) : raw;
  const t = /^\(selected (\d+)x\)\s*/.exec(rest);
  return {
    number: n ? Number(n[1]) : null,
    times: t ? Number(t[1]) : undefined,
    text: t ? rest.slice(t[0].length) : rest,
  };
}

type Picks = ReturnType<typeof useModePicks.getState>['picks'];

/** the modes already chosen for the spell `about` (the server leaves them out of the list): our own last clicks */
export function chosenModes(picks: Picks, selected: number, about: string | null): ModePick[] {
  return selected > 0 && picks?.of === about ? picks.modes.slice(-selected) : [];
}

/** a mode chosen for the spell `about` (`selected` chosen before it), or none (the spell cancelled) */
export function notePick(selected: number, about: string | null, mode: ModePick | null): void {
  const chosen = chosenModes(useModePicks.getState().picks, selected, about);
  useModePicks.setState({ picks: mode ? { of: about, modes: [...chosen, mode] } : null });
}

/**
 * A modal spell asking for a mode when only one is left to choose and there is no Done to stop at (Cancel the only
 * other answer): that mode, to choose without asking.
 */
export function loneMode(
  dialog: GameDialog | null,
): { id: string; mode: ModePick; selected: number; about: string | null } | null {
  if (dialog?.kind !== 'ability') return null;
  const [title, about] = splitMessage(dialog.message ?? '');
  const modes = MODES.exec(title);
  if (!modes || dialog.choices.some(([id]) => id === CHOOSE_OPTION_DONE_ID)) return null;
  const options = dialog.choices.filter(([id]) => id !== CHOOSE_OPTION_CANCEL_ID);
  if (options.length !== 1) return null;
  const [id, text] = options[0]!;
  const { number, text: modeText } = parseOption(text);
  return { id, mode: { number, text: modeText }, selected: Number(modes[1]), about };
}
