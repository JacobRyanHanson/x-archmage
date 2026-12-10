/**
 * The free deck editor's legality panel (DeckLegalityPanel, docs/spec/client-behavior.md §5.7). The bridge runs the
 * engine's validators on the deck; the panel shows until Hide, and runs again on Validate, whenever a whole deck
 * comes in (Load, Import, New, Generate, Add land) and, while it shows, after every change to the deck.
 */
import { create } from 'zustand';
import { bridgeApi, errorMessage } from '@/bridge/client';
import { cardsOnly, useEditors } from './editor-store';

/** pending: a slow format (Historical Type 2) still being checked, after the others are shown */
export type LegalityState = 'legal' | 'partly' | 'illegal' | 'unknown' | 'info' | 'pending';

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
  /** the slow formats are still being checked (the others are shown) */
  checking?: boolean;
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

/**
 * DeckEditorPanel.validateDeck: show the panel and check the deck as it is now (the newest check wins). `quiet` keeps
 * the last result as it is (no dimming) until the new one arrives.
 */
export async function validateDeck(id: string, { quiet = false } = {}): Promise<void> {
  const editor = useEditors.getState().editors[id];
  if (!editor) return;
  const mine = ++seq;
  const shown = useLegality.getState().byEditor[id];
  if (!quiet || !shown) put(id, { status: 'loading', labels: shown?.labels ?? null });
  const current = () => mine === seq && !!useLegality.getState().byEditor[id];
  const deck = cardsOnly(editor);
  try {
    // every format but the slow ones at once (a few ms); those follow (legalitySlow), shown pending meanwhile
    const labels = await bridgeApi<LegalityLabel[]>('legalityQuick', deck);
    if (!current()) return;
    // a re-check keeps a slow format's last result while it is checked again, as the panel keeps the others
    const before = new Map((shown?.labels ?? []).map((l) => [l.name, l]));
    const waiting = labels.some((l) => l.state === 'pending');
    put(id, {
      status: 'done',
      labels: labels.map((l) => (l.state === 'pending' && quiet ? (before.get(l.name) ?? l) : l)),
      checking: waiting,
    });
    if (!waiting) return;
    const slow = new Map((await bridgeApi<LegalityLabel[]>('legalitySlow', deck)).map((l) => [l.name, l]));
    if (!current()) return;
    put(id, { status: 'done', labels: labels.map((l) => slow.get(l.name) ?? l) });
  } catch (err) {
    if (current()) put(id, { status: 'error', labels: null, error: errorMessage(err) });
  }
}

const pending: Record<string, ReturnType<typeof setTimeout>> = {};

/** the deck changed: check it again shortly (one check for a burst of moves), if the panel shows */
export function revalidateSoon(id: string): void {
  clearTimeout(pending[id]);
  pending[id] = setTimeout(() => {
    delete pending[id];
    if (useLegality.getState().byEditor[id]) void validateDeck(id, { quiet: true });
  }, 150);
}

/** the panel's Hide button */
export function hideLegality(id: string): void {
  seq++;
  put(id, null);
}
