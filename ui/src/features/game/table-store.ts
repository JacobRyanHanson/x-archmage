/**
 * Local, view-only table state (never sent to the server): what is being inspected, the side panel's tab and zone,
 * revealed cards kept after the game stops showing them, optimistic skip-button state and the hold-priority flag.
 */
import { playSound } from '@/state/sounds';
import { usePrefs } from '@/state/prefs';
import { create } from 'zustand';
import type { CardView, CardsView } from '@/bridge/types';

/**
 * Cards the game revealed or let you look at. The server stops sending them after a while; their window keeps the
 * last content until you close it (§2.2 step 8). Every other zone is read straight from the game (zoneOptions).
 */
export interface StaleWindow {
  /** `${kind}:${source}` */
  id: string;
  kind: 'revealed' | 'lookedAt';
  /** what showed the cards (the server's name for them: a card, or a player) */
  source: string;
  cards: CardsView;
}

export type SidePanelTab = 'stack' | 'game' | 'chat' | 'zones' | 'hints';

export type SkipMode = 'nextTurn' | 'endStep' | 'main' | 'yourTurn' | 'stack' | 'endBeforeYourTurn';

interface TableState {
  /** the card in the preview, and the element it stands over when there is one (a card raised from your hand) */
  inspected: { card: CardView; anchor: Element | null } | null;
  /** a clicked card's preview stays open (hover is ignored) until the player clicks elsewhere or presses Esc */
  pinned: boolean;
  /** the preview shows the card's other face (its back, or a flip card upside down): see faces.ts */
  otherSide: boolean;
  /** a card's right-click menu (pin, flip), open at the pointer */
  cardMenu: { card: CardView; anchor: Element | null; x: number; y: number } | null;
  zoomed: boolean;
  windows: StaleWindow[];
  /** optimistic pressed skip button until the next PlayerView confirms (activateSkipButton, §5.4) */
  pendingSkip: SkipMode | null | 'cancel';
  holdingPriority: boolean;
  /** temporarily hide modal choices to look at the table */
  peeking: boolean;
  handKey: string;
  /** the side panel's tab, and which zone its Zones tab shows */
  sideTab: SidePanelTab;
  zoneView: string | null;
  setSideTab: (tab: SidePanelTab) => void;
  /** brings a zone forward: the Zones tab on it, the side panel open */
  showZone: (id: string) => void;
  inspect: (card: CardView | null, options?: { anchor?: Element | null }) => void;
  /** closes the preview if it still shows this card (another hover may have replaced it since) */
  release: (card: CardView) => void;
  pin: (card: CardView, options?: { anchor?: Element | null }) => void;
  unpin: () => void;
  /** pins the card's preview turned to its other face, or (already pinned) turns it back over */
  flip: (card: CardView, options?: { anchor?: Element | null }) => void;
  /** the preview shown (pinned or following the pointer) turns to its other side, or back */
  turnOver: () => void;
  openCardMenu: (card: CardView, at: { x: number; y: number; anchor?: Element | null }) => void;
  closeCardMenu: () => void;
  setZoomed: (zoomed: boolean) => void;
  closeWindow: (id: string) => void;
  syncWindows: (update: (windows: StaleWindow[]) => StaleWindow[]) => void;
  setPendingSkip: (mode: SkipMode | null | 'cancel') => void;
  setHolding: (holding: boolean) => void;
  setPeeking: (peeking: boolean) => void;
  setHandKey: (key: string) => void;
  reset: () => void;
}

const initial = {
  inspected: null,
  pinned: false,
  otherSide: false,
  cardMenu: null,
  zoomed: false,
  windows: [],
  pendingSkip: null,
  holdingPriority: false,
  peeking: false,
  handKey: 'Your hand',
  sideTab: 'game' as SidePanelTab,
  zoneView: null as string | null,
};

export const useTable = create<TableState>()((set) => ({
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
  flip: (card, options) =>
    set((state) => {
      const same = state.pinned && state.inspected?.card.id === card.id;
      return {
        inspected: same && state.inspected ? state.inspected : { card, anchor: options?.anchor ?? null },
        pinned: true,
        otherSide: same ? !state.otherSide : true,
      };
    }),
  turnOver: () => set((state) => (state.inspected ? { otherSide: !state.otherSide } : state)),
  openCardMenu: (card, { x, y, anchor }) => set({ cardMenu: { card, anchor: anchor ?? null, x, y } }),
  closeCardMenu: () => set({ cardMenu: null }),
  setZoomed: (zoomed) => set({ zoomed }),
  setSideTab: (sideTab) => set({ sideTab }),
  showZone: (zoneView) => {
    set({ zoneView, sideTab: 'zones' });
    if (usePrefs.getState().sidePanelCollapsed) usePrefs.getState().set('sidePanelCollapsed', false);
  },
  closeWindow: (id) => set((state) => ({ windows: state.windows.filter((w) => w.id !== id) })),
  syncWindows: (update) => set((state) => ({ windows: update(state.windows) })),
  setPendingSkip: (pendingSkip) => {
    // every skip button and hotkey goes through here: its sound, F3's own (GamePanel's skip actions)
    if (pendingSkip === 'cancel') playSound('skipCancel');
    else if (pendingSkip) playSound('skip');
    set({ pendingSkip });
  },
  setHolding: (holdingPriority) => set({ holdingPriority }),
  setPeeking: (peeking) => set({ peeking }),
  setHandKey: (handKey) => set({ handKey }),
  reset: () => set(initial),
}));
