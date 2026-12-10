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
