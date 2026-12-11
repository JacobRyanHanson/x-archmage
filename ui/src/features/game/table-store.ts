/**
 * Local, view-only table state (never sent to the server): what is being inspected, the side panel's tab and zone,
 * revealed cards kept after the game stops showing them, optimistic skip-button state and the hold-priority flag.
 */
import { playSound } from '@/state/sounds';
import { usePrefs } from '@/state/prefs';
import { create } from 'zustand';
import type { CardView, CardsView } from '@/bridge/types';
import type { BoardKind } from './model';

/**
 * Cards the game revealed or let you look at. The server stops sending them as soon as anyone next gets priority; their
 * window keeps the last content for two full rounds of turns (ZoneWindows). Every other zone is read straight from
 * the game (zoneOptions).
 */
export interface StaleWindow {
  /** `${kind}:${source}` */
  id: string;
  kind: 'revealed' | 'lookedAt';
  /** what showed the cards (the server's name for them: a card, or a player) */
  source: string;
  cards: CardsView;
  /** the turn the game last showed them */
  turn: number;
}

/**
 * One board's own say over the kinds of permanent it hides, over the ones every board hides (Preferences): kinds it
 * hides as well, and kinds it shows all the same.
 */
export interface BoardFilter {
  hide: BoardKind[];
  show: BoardKind[];
}

/** what one player's board hides: the kinds every board hides (`everywhere`) and its own, less what it shows */
export function hiddenOn(
  filters: Record<string, BoardFilter>,
  playerId: string,
  everywhere: readonly BoardKind[],
): BoardKind[] {
  const own = filters[playerId];
  return [...new Set([...everywhere, ...(own?.hide ?? [])])].filter((k) => !own?.show.includes(k));
}

export type SidePanelTab = 'stack' | 'game' | 'chat' | 'zones' | 'hints' | 'alerts' | 'choose';

export type SkipMode = 'nextTurn' | 'endStep' | 'main' | 'yourTurn' | 'stack' | 'endBeforeYourTurn';

interface TableState {
  /** the card in the preview, and the element it stands over when there is one (a card raised from your hand) */
  inspected: { card: CardView; anchor: Element | null } | null;
  /** a clicked card's preview stays open (hover is ignored) until the player clicks elsewhere or presses Esc */
  pinned: boolean;
  /** the preview shows the card's other face (its back, or a flip card upside down): see faces.ts */
  otherSide: boolean;
  zoomed: boolean;
  windows: StaleWindow[];
  /** optimistic pressed skip button until the next PlayerView confirms (activateSkipButton, §5.4) */
  pendingSkip: SkipMode | null | 'cancel';
  holdingPriority: boolean;
  handKey: string;
  /** multiplayer: the opponent whose board fills the opponents' area alone, or null for everyone (a view choice) */
  opponentFocus: string | null;
  setOpponentFocus: (playerId: string | null) => void;
  /** each player's board's own filters (a view choice: right-click their banner), by player id */
  boardFilters: Record<string, BoardFilter>;
  /** hide or show a kind on one player's board, whatever every board does */
  setBoardFilter: (playerId: string, kind: BoardKind, hide: boolean) => void;
  /** show every card on one player's board: the kinds it `hides` now */
  showAllOn: (playerId: string, hides: BoardKind[]) => void;
  /** the side panel's tab, and which zone its Zones tab shows */
  sideTab: SidePanelTab;
  zoneView: string | null;
  setSideTab: (tab: SidePanelTab) => void;
  /** brings a zone forward: the Zones tab on it, the side panel open (not over a choice among cards) */
  showZone: (id: string) => void;
  inspect: (card: CardView | null, options?: { anchor?: Element | null }) => void;
  /** closes the preview if it still shows this card (another hover may have replaced it since) */
  release: (card: CardView) => void;
  pin: (card: CardView, options?: { anchor?: Element | null }) => void;
  unpin: () => void;
  /** the preview shown (pinned or following the pointer) turns to its other side, or back */
  turnOver: () => void;
  /** a middle click on a card: pin its preview, or unpin it when it is the one pinned */
  togglePin: (card: CardView, options?: { anchor?: Element | null }) => void;
  setZoomed: (zoomed: boolean) => void;
  syncWindows: (update: (windows: StaleWindow[]) => StaleWindow[]) => void;
  setPendingSkip: (mode: SkipMode | null | 'cancel') => void;
  setHolding: (holding: boolean) => void;
  setHandKey: (key: string) => void;
  reset: () => void;
}

const initial = {
  inspected: null,
  pinned: false,
  otherSide: false,
  zoomed: false,
  windows: [],
  pendingSkip: null,
  holdingPriority: false,
  handKey: 'Your hand',
  sideTab: 'game' as SidePanelTab,
  zoneView: null as string | null,
  opponentFocus: null as string | null,
  boardFilters: {} as Record<string, BoardFilter>,
};

export const useTable = create<TableState>()((set, get) => ({
  ...initial,
  inspect: (card, options) =>
    set((state) =>
      state.pinned
        ? state
        : { inspected: card ? { card, anchor: options?.anchor ?? null } : null, otherSide: false },
    ),
  release: (card) =>
    set((state) => (state.pinned || state.inspected?.card !== card ? state : { inspected: null })),
  pin: (card, options) =>
    set((state) => ({
      inspected: { card, anchor: options?.anchor ?? null },
      pinned: true,
      // pinning the card already shown (hovered or pinned) keeps the side it shows
      otherSide: state.inspected?.card.id === card.id && state.otherSide,
    })),
  unpin: () => set({ inspected: null, pinned: false, otherSide: false }),
  turnOver: () => set((state) => (state.inspected ? { otherSide: !state.otherSide } : state)),
  togglePin: (card, options) => {
    const { pinned, inspected, pin, unpin } = get();
    if (pinned && inspected?.card.id === card.id) unpin();
    else pin(card, options);
  },
  setZoomed: (zoomed) => set({ zoomed }),
  setSideTab: (sideTab) => set({ sideTab }),
  setOpponentFocus: (opponentFocus) => set({ opponentFocus }),
  setBoardFilter: (playerId, kind, hide) =>
    set(({ boardFilters }) => {
      const own = boardFilters[playerId] ?? { hide: [], show: [] };
      const without = (kinds: BoardKind[]) => kinds.filter((k) => k !== kind);
      const next = hide
        ? { hide: [...without(own.hide), kind], show: without(own.show) }
        : { hide: without(own.hide), show: [...without(own.show), kind] };
      return { boardFilters: { ...boardFilters, [playerId]: next } };
    }),
  showAllOn: (playerId, hides) =>
    set(({ boardFilters }) => {
      const show = boardFilters[playerId]?.show ?? [];
      return {
        boardFilters: { ...boardFilters, [playerId]: { hide: [], show: [...new Set([...show, ...hides])] } },
      };
    }),
  showZone: (zoneView) => {
    // a choice among cards keeps its tab: what comes up then is your own choice's doing (Cultivate reveals the lands
    // you just picked, for the others to see), so it is only selected in the Zones tab
    if (get().sideTab === 'choose') return set({ zoneView });
    set({ zoneView, sideTab: 'zones' });
    if (usePrefs.getState().sidePanelCollapsed) usePrefs.getState().set('sidePanelCollapsed', false);
  },
  syncWindows: (update) => set((state) => ({ windows: update(state.windows) })),
  setPendingSkip: (pendingSkip) => {
    // every skip button and hotkey goes through here: its sound, F3's own (GamePanel's skip actions)
    if (pendingSkip === 'cancel') playSound('skipCancel');
    else if (pendingSkip) playSound('skip');
    set({ pendingSkip });
  },
  setHolding: (holdingPriority) => set({ holdingPriority }),
  setHandKey: (handKey) => set({ handKey }),
  reset: () => set(initial),
}));
