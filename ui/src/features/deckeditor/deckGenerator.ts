/**
 * The deck generator dialog's logic (DeckGeneratorDialog, docs/spec/client-behavior.md §5.9): the colour choices
 * and the creature / non-creature / land sliders that always add up to 100.
 */
import type { DeckGeneratorPrefs } from '@/state/prefs';

/** ColorsChooser's entries, in order; x is a random colour */
export const COLOR_CHOICES = [
  'u', 'r', 'b', 'g', 'w', 'x',
  'bu', 'bg', 'br', 'bw', 'ug', 'ur', 'uw', 'gr', 'gw', 'rw', 'xx',
  'bur', 'buw', 'bug', 'brg', 'brw', 'bgw', 'wur', 'wug', 'wrg', 'rgu', 'xxx',
]; // prettier-ignore

/** the entry as mana symbols, e.g. "bu" → "{B}{U}" */
export const colorSymbols = (choice: string) => [...choice.toUpperCase()].map((c) => `{${c}}`).join('');

export const DECK_SIZES = [40, 60, 100] as const;
export const CMC_CHOICES = ['Low', 'Default', 'High'] as const;

export type Ratio = [creatures: number, nonCreatures: number, lands: number];

/**
 * RatioAdjustingSliderGroup: moving one slider takes (or gives) the difference one point at a time from the
 * others, round-robin from where the last move stopped, never taking a slider below 0. Returns the new values and
 * where the round-robin stopped.
 */
export function rebalance(
  values: Ratio,
  source: number,
  next: number,
  cursor: number,
): { values: Ratio; cursor: number } {
  const out: number[] = [...values];
  const clamp = (v: number) => Math.max(0, Math.min(100, v));
  out[source] = clamp(next);
  let remaining = clamp(next) - (values[source] ?? 0);
  // the old loop never ended when nothing could give; the values always add up to 100, so this is only a guard
  for (let guard = 0; remaining !== 0 && guard < 1000; guard++) {
    const value = out[cursor] ?? 0;
    if (cursor !== source && (remaining < 0 || value > 0)) {
      const step = Math.sign(remaining);
      out[cursor] = clamp(value - step);
      remaining -= step;
    }
    cursor = (cursor + 1) % out.length;
  }
  return { values: out as Ratio, cursor };
}

/** what generateDeck takes (DeckGenerator.Options) */
export function generatorOptions(p: DeckGeneratorPrefs, format: string, deckSize: number) {
  return {
    colors: p.colors,
    format,
    deckSize,
    singleton: p.singleton,
    artifacts: p.artifacts,
    nonBasicLands: p.nonBasicLands,
    colorless: p.colorless,
    commander: p.commander,
    advanced: p.advanced,
    creaturePercentage: p.creaturePercentage,
    nonCreaturePercentage: p.nonCreaturePercentage,
    landPercentage: p.landPercentage,
    cmc: p.cmc,
  };
}
