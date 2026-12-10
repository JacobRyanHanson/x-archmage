import { create } from 'zustand';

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
