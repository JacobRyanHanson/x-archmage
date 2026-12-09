/**
 * The free deck editor's legality panel (DeckLegalityPanel, docs/spec/client-behavior.md §5.7). The bridge runs the
 * engine's validators on the deck; the panel shows until Hide, and runs again on Validate and whenever a whole deck
 * comes in (Load, Import, New, Generate, Add land) — single card moves don't re-run it, as before.
 */
import { create } from 'zustand';
import { bridgeApi, errorMessage } from '@/bridge/client';
import { cardsOnly, useEditors } from './editor-store';

export type LegalityState = 'legal' | 'partly' | 'illegal' | 'unknown' | 'info';

/** one label: a format's validator, the EDH power level, or a commander bracket */
export interface LegalityLabel {
  kind: 'format' | 'power' | 'bracket';
  /** the label text: the validator's short name, "EDH Power Level: N", "B1"… */
  name: string;
  /** the validator's full name, "EDH Power Level", "Bracket 1"… */
  title: string;
  state: LegalityState;
  /** clicking the label selects these cards in both grids */
  cards: string[];
  /** format: the first 20 problems, sorted */
  errors?: { group: string; message: string }[];
  /** format: why validation itself failed */
  failure?: string;
  /** power: the level and the 25 strongest hints */
  level?: number;
  hints?: string[];
  /** bracket: what each limit found */
  groups?: { name: string; count: number; max: number | null; cards: string[] }[];
}

export interface Legality {
  status: 'loading' | 'done' | 'error';
  labels: LegalityLabel[] | null;
  error?: string;
}

/** by editor id; no entry = the panel is hidden */
export const useLegality = create<{ byEditor: Record<string, Legality> }>(() => ({ byEditor: {} }));

let seq = 0;

const put = (id: string, value: Legality | null) =>
  useLegality.setState((s) => {
    const byEditor = { ...s.byEditor };
    if (value) byEditor[id] = value;
    else delete byEditor[id];
    return { byEditor };
  });

/** DeckEditorPanel.validateDeck: show the panel and check the deck as it is now (the newest check wins) */
export async function validateDeck(id: string): Promise<void> {
  const editor = useEditors.getState().editors[id];
  if (!editor) return;
  const mine = ++seq;
  put(id, { status: 'loading', labels: useLegality.getState().byEditor[id]?.labels ?? null });
  try {
    const labels = await bridgeApi<LegalityLabel[]>('legality', cardsOnly(editor));
    if (mine === seq && useLegality.getState().byEditor[id]) put(id, { status: 'done', labels });
  } catch (err) {
    if (mine === seq && useLegality.getState().byEditor[id])
      put(id, { status: 'error', labels: null, error: errorMessage(err) });
  }
}

/** the panel's Hide button */
export function hideLegality(id: string): void {
  seq++;
  put(id, null);
}
