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
 * window keeps the last content for the rest of the turn (ZoneWindows). Every other zone is read straight from the
 * game (zoneOptions).
 */
export interface StaleWindow {
  /** `${kind}:${source}` */
  id: string;
  kind: 'revealed' | 'lookedAt';
  /** what showed the cards (the server's name for them: a card, or a player) */
  source: string;
  cards: CardsView;
}

/** the kinds hidden on every board (`all`) and on each player's board as well (by player id) */
export interface BoardFilters {
  all: BoardKind[];
  players: Record<string, BoardKind[]>;
}

/** what one player's board hides: every board's filters and their own */
export const hiddenOn = ({ all, players }: BoardFilters, playerId: string): BoardKind[] => [
  ...all,
  ...(players[playerId] ?? []).filter((k) => !all.includes(k)),
];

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
  /** the kinds of permanent hidden on every board, and on each player's own (a view choice: right-click a banner) */
  boardFilters: BoardFilters;
  /**
   * hide or show a kind on one player's board (`playerId`) or on every board (null). Showing it on one board while
   * every board hides it hides it on each of the `others` instead.
   */
  setBoardFilter: (playerId: string | null, kind: BoardKind, hide: boolean, others: string[]) => void;
  /** show every card on one player's board (as above), or on every board (null) */
  clearBoardFilters: (playerId: string | null, others: string[]) => void;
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
  boardFilters: { all: [], players: {} } as BoardFilters,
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
  setBoardFilter: (playerId, kind, hide, others) =>
    set(({ boardFilters: { all, players } }) => {
      const without = (kinds: BoardKind[] = []) => kinds.filter((k) => k !== kind);
      const each = (update: (kinds: BoardKind[] | undefined, id: string) => BoardKind[]) =>
        Object.fromEntries(
          [...new Set([...Object.keys(players), ...others])].map((id) => [id, update(players[id], id)]),
        );
      if (playerId === null)
        return {
          boardFilters: { all: hide ? [...without(all), kind] : without(all), players: each(without) },
        };
      if (hide)
        return {
          boardFilters: { all, players: { ...players, [playerId]: [...without(players[playerId]), kind] } },
        };
      if (!all.includes(kind))
        return { boardFilters: { all, players: { ...players, [playerId]: without(players[playerId]) } } };
      // every board hid it: now every board but this one
      return {
        boardFilters: {
          all: without(all),
          players: each((kinds, id) => (id === playerId ? without(kinds) : [...without(kinds), kind])),
        },
      };
    }),
  clearBoardFilters: (playerId, others) =>
    set(({ boardFilters: { all, players } }) => {
      if (playerId === null) return { boardFilters: { all: [], players: {} } };
      const rest = Object.fromEntries(
        others.map((id) => [id, [...(players[id] ?? []).filter((k) => !all.includes(k)), ...all]]),
      );
      return { boardFilters: { all: [], players: { ...players, ...rest, [playerId]: [] } } };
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
