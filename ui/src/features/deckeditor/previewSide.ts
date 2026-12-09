import { create } from 'zustand';
import type { CatalogCard } from '@/state/catalog';

/** the layouts whose other side the preview can flip to ('adventure' names its spell, which is no other side) */
const TURNABLE = new Set(['transform', 'mdfc', 'meld', 'flip']);

/** the other side's name when the printing has one to flip to */
export const otherSideOf = (printing: CatalogCard | undefined): string | null =>
  printing?.otherSide && TURNABLE.has(printing.layout) ? printing.otherSide : null;

/** which printing (setNumberKey) the preview shows flipped over, shared by the preview and the deck's menu */
export const usePreviewSide = create<{ turned: string | null; toggle: (key: string) => void }>()((set) => ({
  turned: null,
  toggle: (key) => set((s) => ({ turned: s.turned === key ? null : key })),
}));
