/**
 * The deck editors opened by the server (DeckEditorPanel, docs/spec/client-behavior.md §5): building a limited
 * deck (CONSTRUCT), sideboarding between games (SIDEBOARD) and viewing a limited deck (VIEW_LIMITED_DECK). While
 * the server's clock runs, the deck is sent each second it has changed (updateDeck); at zero the editor closes without
 * submitting and the server uses the last deck it got. Only moves between the deck and the sideboard, and adding
 * basic lands where allowed, keep the deck the server dealt: anything else makes it clear the deck.
 */
import { create } from 'zustand';
import { bridgeApi, cards, session } from '@/bridge/client';
import type { DeckCardInfo, DeckCardLists, SimpleCardView, TableClientMessage } from '@/bridge/types';
import { tournamentOfTable } from '@/features/tournament/tournament-store';
import { useApp } from '@/state/app';
import { lookupPrinting, useCatalog } from '@/state/catalog';
import { stamp } from '@/state/gameLog';
import { usePrefs } from '@/state/prefs';
import { recordPatcher } from '@/state/records';

export type EditorMode =
  'FREE_BUILDING' | 'LIMITED_BUILDING' | 'LIMITED_SIDEBOARD_BUILDING' | 'SIDEBOARDING' | 'VIEW_LIMITED_DECK';

/** DeckEditorMode titles, used in the window name */
export const MODE_TITLES: Record<EditorMode, string> = {
  FREE_BUILDING: '',
  LIMITED_BUILDING: 'building',
  LIMITED_SIDEBOARD_BUILDING: 'sideboard building',
  SIDEBOARDING: 'sideboarding',
  VIEW_LIMITED_DECK: 'view',
};

/** one physical card; the id is the editor's own (the old client made new ones too) */
export interface DeckCard {
  id: string;
  setCode: string;
  cardNumber: string;
}

export interface Editor {
  /** the old window name: one editor per name; a re-sent request only brings it forward */
  id: string;
  mode: EditorMode;
  tableId: string | null;
  parentTableId: string | null;
  /** the deck's name as the server sent it or as last saved; the name field is copied in only on Save */
  deckName: string;
  main: DeckCard[];
  side: DeckCard[];
  /** cards hidden from the grids (still in the deck) */
  hidden: string[];
  /** the countdown: `timeout` seconds at `timeoutAt`; 0 = none */
  timeout: number;
  timeoutAt: number;
  /** "Submit in 1 min" pressed: when it submits */
  submitAt: number | null;
}

export const useEditors = create<{ editors: Record<string, Editor> }>(() => ({ editors: {} }));

/** each editor's countdown end and autosave: the deck goes to the server when it changes, at most once a second */
interface Timers {
  end?: ReturnType<typeof setTimeout>;
  /** stops listening for deck changes */
  unsubscribe?: () => void;
  /** a send waiting out the rest of the second since the last one */
  pending?: ReturnType<typeof setTimeout>;
  /** the last deck sent, as JSON, and when */
  sent?: string;
  sentAt?: number;
}
const timers = new Map<string, Timers>();
let nextCardId = 1;
const newId = () => `c${nextCardId++}`;

export const isOnline = (mode: EditorMode) => mode !== 'FREE_BUILDING';
/** the modes the server times and that submit */
export const isTimed = (mode: EditorMode) =>
  mode === 'LIMITED_BUILDING' || mode === 'LIMITED_SIDEBOARD_BUILDING' || mode === 'SIDEBOARDING';
export const canAddLand = (mode: EditorMode) =>
  mode === 'FREE_BUILDING' || mode === 'LIMITED_BUILDING' || mode === 'LIMITED_SIDEBOARD_BUILDING';

/** MageFrame.showDeckEditor's window name */
export function editorTitle(mode: EditorMode, deckName: string, tableId: string | null): string {
  let name = mode === 'FREE_BUILDING' ? 'Deck Editor' : `Deck Editor - ${MODE_TITLES[mode]}`;
  if (deckName) name += ` - ${deckName}`;
  if (tableId) name += ` - table ${tableId}`;
  return name;
}

/** the callback's mode: SIDEBOARD's flag says the match is limited */
export function modeOf(method: 'CONSTRUCT' | 'SIDEBOARD' | 'VIEW_LIMITED_DECK', flag: boolean): EditorMode {
  if (method === 'CONSTRUCT') return 'LIMITED_BUILDING';
  if (method === 'VIEW_LIMITED_DECK') return 'VIEW_LIMITED_DECK';
  return flag ? 'LIMITED_SIDEBOARD_BUILDING' : 'SIDEBOARDING';
}

const fromView = (cardsView: Record<string, SimpleCardView> | null | undefined): DeckCard[] =>
  Object.values(cardsView ?? {}).map((c) => ({
    id: newId(),
    setCode: c.expansionSetCode,
    cardNumber: c.cardNumber,
  }));

/** CONSTRUCT / SIDEBOARD / VIEW_LIMITED_DECK */
export function openServerEditor(
  method: 'CONSTRUCT' | 'SIDEBOARD' | 'VIEW_LIMITED_DECK',
  message: TableClientMessage,
  now = Date.now(),
): string {
  const mode = modeOf(method, message.flag);
  const deckName = message.deck?.name ?? '';
  const id = editorTitle(mode, deckName, message.currentTableId);
  void useCatalog.getState().load();
  if (!useEditors.getState().editors[id]) {
    // VIEW_LIMITED_DECK's time is the open requests, not a clock
    const timeout = isTimed(mode) ? Math.max(0, message.time) : 0;
    useEditors.setState((s) => ({
      editors: {
        ...s.editors,
        [id]: {
          id,
          mode,
          tableId: message.currentTableId,
          parentTableId: message.parentTableId ?? null,
          deckName,
          main: fromView(message.deck?.cards),
          side: fromView(message.deck?.sideboard),
          hidden: [],
          timeout,
          timeoutAt: now,
          submitAt: null,
        },
      },
    }));
    if (timeout > 0) startTimers(id, timeout);
  }
  useApp.getState().navigate({ screen: 'construct', editorId: id });
  return id;
}

function startTimers(id: string, seconds: number): void {
  const entry: Timers = {
    // at zero the editor closes; the server keeps the last deck it got
    end: setTimeout(() => closeEditor(id), seconds * 1000),
  };
  const send = () => {
    entry.pending = undefined;
    const e = useEditors.getState().editors[id];
    if (!e?.tableId) return;
    const deck = cardsOnly(e);
    const json = JSON.stringify(deck);
    if (json === entry.sent) return;
    entry.sent = json;
    entry.sentAt = Date.now();
    void session('updateDeck', e.tableId, deck).catch(() => undefined);
  };
  // the deck changed: sent at once, or when a second has passed since the last send (as often as the old client)
  entry.unsubscribe = useEditors.subscribe((state, prev) => {
    const e = state.editors[id];
    const before = prev.editors[id];
    if (!e || entry.pending) return;
    if (before && e.main === before.main && e.side === before.side && e.deckName === before.deckName) return;
    entry.pending = setTimeout(send, Math.max(0, 1000 - (Date.now() - (entry.sentAt ?? 0))));
  });
  // the deck as opened goes once, a second in (as the old client's first tick)
  entry.pending = setTimeout(send, 1000);
  timers.set(id, entry);
}

function stopAutosave(id: string): void {
  const t = timers.get(id);
  if (!t) return;
  t.unsubscribe?.();
  clearTimeout(t.pending);
  t.unsubscribe = t.pending = undefined;
}

/* ------------------------------------------------------------------ the deck sent */

const infoOf = (c: DeckCard): DeckCardInfo => ({
  cardName: lookupPrinting(c.setCode, c.cardNumber)?.name ?? '',
  setCode: c.setCode,
  cardNumber: c.cardNumber,
  amount: 1,
});

/** Deck.prepareCardsOnlyDeck: the name and one entry per physical card, no author or layout */
export function cardsOnly(e: Pick<Editor, 'deckName' | 'main' | 'side'>): DeckCardLists {
  return {
    name: e.deckName,
    cards: e.main.map(infoOf),
    sideboard: e.side.map(infoOf),
  } as unknown as DeckCardLists;
}

/** Submit: stops the autosave for good; true closes the editor (the server reports a refusal itself) */
export async function submitEditor(id: string): Promise<boolean> {
  const e = useEditors.getState().editors[id];
  if (!e?.tableId) return false;
  stopAutosave(id);
  const deck = cardsOnly(e);
  const ok = await session<boolean>('submitDeck', e.tableId, deck);
  if (e.mode === 'LIMITED_BUILDING') void autoSaveLimitedDeck(deck);
  if (ok) closeEditor(id);
  return Boolean(ok);
}

/** Submit in 1 min: the deck as it is then; it cannot be called off */
export function submitLater(id: string, now = Date.now()): void {
  const e = useEditors.getState().editors[id];
  if (!e || e.submitAt) return;
  patch(id, { submitAt: now + 60_000 });
  setTimeout(() => {
    if (useEditors.getState().editors[id]) void submitEditor(id).catch(() => undefined);
  }, 60_000);
}

/** SessionHandler.autoSaveLimitedDeck: gamelogs/<yyyyMMdd_HHmmss>_limited.dck, if the preference is on */
async function autoSaveLimitedDeck(deck: DeckCardLists): Promise<void> {
  if (!usePrefs.getState().draftLimitedAutoSave) return;
  const file = `${stamp(Date.now())}_limited.dck`;
  try {
    const { content } = await cards<{ content: string }>('exportDeck', 'XMAGE', deck);
    await bridgeApi('appendGameLog', file, content, true);
  } catch {
    // only logged by the old client
  }
}

/** removeDeckEditor: timers stop, the editor goes; nothing is sent. The free editor stays as it was left (its
 * New starts over), so it opens again where it was */
export function closeEditor(id: string): void {
  const e = useEditors.getState().editors[id];
  if (e?.mode !== 'FREE_BUILDING') {
    clearTimeout(timers.get(id)?.end);
    stopAutosave(id);
    timers.delete(id);
    useEditors.setState((s) => {
      const { [id]: _gone, ...rest } = s.editors;
      return { editors: rest };
    });
  }
  const app = useApp.getState();
  if (app.route.screen !== 'construct' || app.route.editorId !== id) return;
  if (e?.mode === 'VIEW_LIMITED_DECK' || e?.mode === 'FREE_BUILDING') {
    app.back();
    const now = useApp.getState().route;
    if (now.screen === 'construct' && now.editorId === id) {
      app.navigate({ screen: app.connection === 'online' ? 'lobby' : 'home' });
    }
    return;
  }
  const tournament = tournamentOfTable(e?.parentTableId) ?? tournamentOfTable(e?.tableId);
  app.navigate(
    tournament
      ? { screen: 'tournament', tournamentId: tournament.tournamentId, tableId: tournament.tableId }
      : { screen: 'lobby' },
  );
}

/** the connection is gone: the server's editors close (the free one stays) */
export function dropOnlineEditors(): void {
  for (const e of Object.values(useEditors.getState().editors)) {
    if (!isOnline(e.mode)) continue;
    clearTimeout(timers.get(e.id)?.end);
    stopAutosave(e.id);
    timers.delete(e.id);
  }
  useEditors.setState((s) => ({
    editors: Object.fromEntries(Object.entries(s.editors).filter(([, e]) => !isOnline(e.mode))),
  }));
}

/* ------------------------------------------------------------------ moves */

const patch = recordPatcher(useEditors, 'editors');

export type Zone = 'main' | 'side';

/** move cards (the same ones: ids are kept) from one zone to the other */
export function moveCards(id: string, ids: string[], to: Zone): void {
  const set = new Set(ids);
  patch(id, (e) => {
    const from = to === 'main' ? e.side : e.main;
    const moving = from.filter((c) => set.has(c.id));
    if (!moving.length) return {};
    const rest = from.filter((c) => !set.has(c.id));
    return to === 'main'
      ? { side: rest, main: [...e.main, ...moving] }
      : { main: rest, side: [...e.side, ...moving] };
  });
}

/** New: in the server's modes every main deck card goes to the sideboard */
export function moveAllToSideboard(id: string): void {
  patch(id, (e) => ({ side: [...e.side, ...e.main], main: [] }));
}

/** Hide: from the main deck the cards also move to the sideboard; hidden ones stay in the deck */
export function hideCards(id: string, ids: string[], zone: Zone): void {
  if (zone === 'main') moveCards(id, ids, 'side');
  patch(id, (e) => ({ hidden: [...new Set([...e.hidden, ...ids])] }));
}

export function showAllHidden(id: string): void {
  patch(id, { hidden: [] });
}

/** Add Land: new basics in the main deck */
export function addCards(id: string, list: Pick<DeckCardInfo, 'setCode' | 'cardNumber'>[]): void {
  const added = list.map((c) => ({ id: newId(), setCode: c.setCode, cardNumber: c.cardNumber }));
  patch(id, (e) => ({ main: [...e.main, ...added] }));
}

/** Save: the name field becomes the deck's name */
export function renameDeck(id: string, name: string): void {
  patch(id, { deckName: name });
}

/* ------------------------------------------------------------------ free building */

export const FREE_EDITOR = editorTitle('FREE_BUILDING', '', null);

/** where the free editor's deck is kept between visits, a reload too */
const FREE_SAVED = 'archmage.freeEditor';

/** one saved card: its printing, and whether it was hidden */
type SavedCard = [setCode: string, cardNumber: string, hidden?: 1];

/** the free editor's deck as last left (new card ids: they only count within a run) */
function loadFreeDeck(): Pick<Editor, 'deckName' | 'main' | 'side' | 'hidden'> | null {
  try {
    const raw = globalThis.localStorage?.getItem(FREE_SAVED);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { deckName?: string; main?: SavedCard[]; side?: SavedCard[] };
    const hidden: string[] = [];
    const cards = (list: SavedCard[] | undefined) =>
      (list ?? []).map(([setCode, cardNumber, isHidden]) => {
        const card = { id: newId(), setCode, cardNumber };
        if (isHidden) hidden.push(card.id);
        return card;
      });
    return { deckName: saved.deckName ?? '', main: cards(saved.main), side: cards(saved.side), hidden };
  } catch {
    return null;
  }
}

let savedFree: Editor | undefined;
// every change to the free editor is kept (a moment later, once a burst of changes settles)
let saveTimer: ReturnType<typeof setTimeout> | undefined;
useEditors.subscribe((s) => {
  const free = s.editors[FREE_EDITOR];
  if (!free || free === savedFree) return;
  savedFree = free;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const hidden = new Set(free.hidden);
    const cards = (list: DeckCard[]): SavedCard[] =>
      list.map((c) => (hidden.has(c.id) ? [c.setCode, c.cardNumber, 1] : [c.setCode, c.cardNumber]));
    try {
      globalThis.localStorage?.setItem(
        FREE_SAVED,
        JSON.stringify({ deckName: free.deckName, main: cards(free.main), side: cards(free.side) }),
      );
    } catch {
      // storage full or off: kept for this run only
    }
  }, 300);
});

/**
 * the "Deck Editor" button (and the game menu's): one free editor, kept open across screens (and a disconnect) and
 * in the browser's storage, so it opens as it was left, a reload too
 */
export function openFreeEditor(): void {
  void useCatalog.getState().load();
  if (!useEditors.getState().editors[FREE_EDITOR]) {
    useEditors.setState((s) => ({
      editors: {
        ...s.editors,
        [FREE_EDITOR]: {
          id: FREE_EDITOR,
          mode: 'FREE_BUILDING',
          tableId: null,
          parentTableId: null,
          deckName: '',
          main: [],
          side: [],
          hidden: [],
          ...loadFreeDeck(),
          timeout: 0,
          timeoutAt: 0,
          submitAt: null,
        },
      },
    }));
  }
  useApp.getState().navigate({ screen: 'construct', editorId: FREE_EDITOR });
}

const toCards = (
  list: Pick<DeckCardInfo, 'setCode' | 'cardNumber' | 'amount'>[] | null | undefined,
): DeckCard[] =>
  (list ?? []).flatMap((c) =>
    Array.from({ length: Math.max(1, c.amount ?? 1) }, () => ({
      id: newId(),
      setCode: c.setCode,
      cardNumber: c.cardNumber,
    })),
  );

/** Load / Import / a dropped file: the deck replaces the editor's (Deck.load: amounts expanded, layout unused) */
export function loadIntoEditor(id: string, deck: DeckCardLists): void {
  patch(id, {
    deckName: deck.name ?? '',
    main: toCards(deck.cards),
    side: toCards(deck.sideboard),
    hidden: [],
  });
}

/** Import from clipboard, append: the cards are added to the deck and sideboard as they are */
export function appendToEditor(id: string, deck: DeckCardLists): void {
  patch(id, (e) => ({
    main: [...e.main, ...toCards(deck.cards)],
    side: [...e.side, ...toCards(deck.sideboard)],
  }));
}

/** New, free: an empty deck */
export function newDeck(id: string): void {
  patch(id, { deckName: '', main: [], side: [], hidden: [] });
}

/** a new copy of a printing (double-click in the search; Alt for the sideboard) */
export function addPrinting(id: string, setCode: string, cardNumber: string, zone: Zone): void {
  const card = { id: newId(), setCode, cardNumber };
  patch(id, (e) => (zone === 'main' ? { main: [...e.main, card] } : { side: [...e.side, card] }));
}

/** free mode: double-click deletes */
export function removeCards(id: string, ids: string[]): void {
  const set = new Set(ids);
  patch(id, (e) => ({
    main: e.main.filter((c) => !set.has(c.id)),
    side: e.side.filter((c) => !set.has(c.id)),
    hidden: e.hidden.filter((h) => !set.has(h)),
  }));
}

/** Duplicate selected cards (free only): new copies in the same grid */
export function duplicateCards(id: string, ids: string[], zone: Zone): void {
  const set = new Set(ids);
  patch(id, (e) => {
    const list = zone === 'main' ? e.main : e.side;
    const copies = list.filter((c) => set.has(c.id)).map((c) => ({ ...c, id: newId() }));
    return zone === 'main' ? { main: [...e.main, ...copies] } : { side: [...e.side, ...copies] };
  });
}
