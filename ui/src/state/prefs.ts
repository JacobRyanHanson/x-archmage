import { AVATAR_IDS, isAvatarId } from '@/components/mtg/avatars';
import type { SortBy, SortKey } from '@/components/mtg/cardSort';
import { DEFAULT_ALT_HOTKEYS, DEFAULT_HOTKEYS, type HotkeyId, type KeyBinding } from './hotkeyDefaults';
import type { ProfanityLevel } from './profanity';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { TableProfile, TableSettings } from '@/features/lobby/tableSettings';
import type { TournamentSettings } from '@/features/lobby/tournamentSettings';
import type { BoardKind } from '@/features/game/model';

/** A server the user can connect to. */
export interface SoundGroups {
  /** board, combat, prompt-needed, won/lost */
  game: boolean;
  /** draft picks and the draft/sideboarding countdowns */
  draft: boolean;
  /** skip (pass) buttons and the left prompt button */
  skip: boolean;
  /** lobby, tables, tournaments, whispers */
  other: boolean;
}

export interface ServerEntry {
  id: string;
  name: string;
  host: string;
  port: number;
}

export const DEFAULT_SERVERS: ServerEntry[] = [
  { id: 'xmage-beta', name: 'XMage Beta (public)', host: 'beta.xmage.today', port: 17171 },
  { id: 'local', name: 'Local server', host: 'localhost', port: 17171 },
];

export type CardSize = 'sm' | 'md' | 'lg';

/** The built-in game table surfaces (see features/game/table-backgrounds.ts); `custom:<id>` is one of your own pictures. */
export const BUILT_IN_TABLES = [
  'walnut',
  'tavern',
  'rosewood',
  'cherry',
  'oak',
  'smoked',
  'herringbone',
  'cedar',
  'barn',
  'driftwood',
  'pine',
  'saddle',
] as const;
export type TableBackground = (typeof BUILT_IN_TABLES)[number] | `custom:${string}`;

/** Purely visual and local preferences. Server-relevant settings live in `userData` and are sent as-is. */
export interface DeckGridSettings {
  /** the sort's keys in turn, set from the list's column headers (sortKeysOf reads older settings) */
  sort?: SortKey[];
  /** the one sort kept before sorts by several keys */
  sortBy: SortBy;
  /** card images in columns, or a deck list */
  view: 'cards' | 'list';
  /** the card images in a column per category, or side by side in the sort's order */
  piles: boolean;
  /** the one sort's order reversed, before sorts by several keys */
  descending: boolean;
}

export const DECK_GRID_DEFAULTS: DeckGridSettings = {
  sortBy: 'Card Type',
  view: 'cards',
  piles: true,
  descending: false,
};

export interface DeckEditorSplits {
  search: number;
  side: number;
  stacked: number;
}

export const DECK_EDITOR_SPLITS: DeckEditorSplits = { search: 5 / 9, side: 0.66, stacked: 0.5 };

/** DeckGeneratorDialog's saved values (PreferencesDialog KEY_NEW_DECK_GENERATOR_*) */
export interface DeckGeneratorPrefs {
  /** a ColorsChooser entry; x is a random colour */
  colors: string;
  /** the format/set; null until the first generate (then the deck size pref applies too) */
  format: string | null;
  deckSize: 40 | 60 | 100;
  singleton: boolean;
  artifacts: boolean;
  nonBasicLands: boolean;
  colorless: boolean;
  commander: boolean;
  advanced: boolean;
  creaturePercentage: number;
  nonCreaturePercentage: number;
  landPercentage: number;
  cmc: 'Low' | 'Default' | 'High';
}

export const DECK_GENERATOR_DEFAULTS: DeckGeneratorPrefs = {
  colors: 'u',
  format: null,
  deckSize: 60,
  singleton: false,
  artifacts: false,
  nonBasicLands: false,
  colorless: false,
  commander: false,
  advanced: false,
  // DeckGeneratorPool.DEFAULT_*_PERCENTAGE
  creaturePercentage: 38,
  nonCreaturePercentage: 21,
  landPercentage: 41,
  cmc: 'Default',
};

/** the colours a player can pick for their own name in chat and the game log (all legible on the dark theme) */
export const PLAYER_COLORS = [
  { value: '#E2B356', label: 'Gold' },
  { value: '#F0954A', label: 'Amber' },
  { value: '#F2694F', label: 'Coral' },
  { value: '#E77FB3', label: 'Rose' },
  { value: '#A897C2', label: 'Lavender' },
  { value: '#4FA6EE', label: 'Sky' },
  { value: '#3FC1C9', label: 'Teal' },
  { value: '#4DB877', label: 'Green' },
  { value: '#A6CF4F', label: 'Lime' },
  { value: '#F0E4C0', label: 'Ivory' },
] as const;

const randomPlayerColor = () => PLAYER_COLORS[Math.floor(Math.random() * PLAYER_COLORS.length)]!.value;

export interface Prefs {
  servers: ServerEntry[];
  lastServerId: string;
  username: string;
  /** the last login without a password: the app logs back in with it when it starts again, until a disconnect */
  resumeLogin: { server: ServerEntry; username: string } | null;
  uiScale: number;
  reducedMotion: boolean;
  hoverDelayMs: number;
  battlefieldCardSize: CardSize;
  /** the kinds of permanent left off every battlefield (a "+N" tile stands for them); a board may show them still */
  hiddenOnBoards: BoardKind[];
  tableBackground: TableBackground;
  /** the id of your own uploaded picture (customImages) shown on your plate instead of your built-in avatar; only
   * you see it. null: the built-in one */
  customAvatar: string | null;
  /** the game's right panel (stack, log, chat) folded to a strip of icons */
  sidePanelCollapsed: boolean;
  /** the hand folded to a strip of card tops (a hovered card still rises in full), leaving the table more room */
  handCollapsed: boolean;
  /** a hand too full to lay out side by side wraps into rows you scroll, instead of overlapping (off by default) */
  handScroll: boolean;
  /** your battlefield folded to its top line, giving the opponents the room */
  boardCollapsed: boolean;
  /** battlefield zoom (Ctrl + scroll), like the browser's Ctrl +/− for the cards only; 1 = 100% */
  boardZoom: number;
  /** the old client's four sound groups (soundsOn, soundsDraftOn, soundsSkipButtonsOn, soundsOtherOn), all on */
  sounds: SoundGroups;
  /** every action's first key (the game's controlXxx and the rest, see hotkeys.ts); null = no key */
  hotkeys: Record<HotkeyId, KeyBinding | null>;
  /** every action's second key; null = none */
  hotkeysAlt: Record<HotkeyId, KeyBinding | null>;
  soundVolume: number;
  /** usernames ignored per server host (same semantics as the old client's ignore list) */
  ignoreList: Record<string, string[]>;
  /** your name's colour in chat, the game log and on your player badge (this computer only); random at first */
  myColor: string;
  /** the chat's profanity filter (gameUseProfanityFilter): off, on, strict; set by whispering yourself */
  profanityFilter: ProfanityLevel;
  /** the lobby's table filters, the old client's `tablePanelFilterSettings` string (x on, - off; missing = on) */
  tableFilters: string;
  /** New Table settings: "last" (loaded on every open, saved on Create) and the two saved profiles */
  /** New Tournament settings, the same three profiles */
  tournamentProfiles: Partial<Record<TableProfile, Partial<TournamentSettings>>>;
  /** the Join dialog's password, remembered for the next join (newTablePasswordJoin) */
  newTablePasswordJoin: string;
  /** the draft's picks: sort order, columns per category, cards or a list (draftSortBy, draftPilesToggle, draftView) */
  draftSortBy: SortBy;
  draftPilesToggle: boolean;
  /** the picks' sort ascending, or reversed (draftSortAscending) */
  draftSortAscending: boolean;
  draftView: 'cardView' | 'listView';
  /** write each game's log to gamelogs/<time>_<game type>_<game number>.html when it ends (gameLogAutoSave) */
  gameLogAutoSave: boolean;
  /** write each draft's picks to gamelogs/Draft_<time>_<draftId>.draft (draftLogAutoSave) */
  draftLogAutoSave: boolean;
  /** write the deck submitted after a draft or sealed to gamelogs/<time>_limited.dck (draftLimitedAutoSave) */
  draftLimitedAutoSave: boolean;
  /** the deck's and the sideboard's own sort and view (DeckArea.Settings' grid settings) */
  deckEditorGrids: Record<'main' | 'side', DeckGridSettings>;
  /** the card search's text scopes (deckEditorSearchNames / Types / Rules / Unique) */
  deckEditorSearchNames: boolean;
  deckEditorSearchTypes: boolean;
  deckEditorSearchRules: boolean;
  deckEditorSearchUnique: boolean;
  /** the card search's results: a list, or card images (refused above 350 cards) */
  deckEditorSearchView: 'list' | 'grid';
  /**
   * the deck editor's dividers, each as the first pane's share (editorHorizontalDividerLocation*, DeckArea's
   * divider): search over deck (free building), deck beside sideboard, deck over pool (limited building)
   */
  deckEditorSplits: DeckEditorSplits;
  /** the deck generator dialog's last choices (newDeckGenerator*) */
  deckGenerator: DeckGeneratorPrefs;
  tableProfiles: Partial<Record<TableProfile, Partial<TableSettings>>>;
  /** last deck used for quick join, by deck library path */
  lastDeckPath: string | null;
  /** the server-relevant settings (UserData), as edited in Preferences; the old client's defaults fill the rest */
  userData: Record<string, unknown> | null;
}

interface PrefsActions {
  set: <K extends keyof Prefs>(key: K, value: Prefs[K]) => void;
  patch: (patch: Partial<Prefs>) => void;
  upsertServer: (server: ServerEntry) => void;
  removeServer: (id: string) => void;
}

/** the defaults of the settings Preferences edits (all but your chat colour, picked at random): what it resets to */
export const PREFERENCE_DEFAULTS = {
  uiScale: 1,
  reducedMotion: false,
  hoverDelayMs: 300,
  battlefieldCardSize: 'md',
  hiddenOnBoards: [] as BoardKind[],
  tableBackground: 'walnut',
  handScroll: false,
  sounds: { game: true, draft: true, skip: true, other: true },
  hotkeys: DEFAULT_HOTKEYS,
  hotkeysAlt: DEFAULT_ALT_HOTKEYS,
  soundVolume: 0.8,
  profanityFilter: '0',
  gameLogAutoSave: true,
  draftLogAutoSave: true,
  draftLimitedAutoSave: true,
} satisfies Partial<Prefs>;

export const usePrefs = create<Prefs & PrefsActions>()(
  persist(
    (set) => ({
      servers: DEFAULT_SERVERS,
      lastServerId: DEFAULT_SERVERS[0]!.id,
      username: '',
      resumeLogin: null,
      ...PREFERENCE_DEFAULTS,
      customAvatar: null,
      sidePanelCollapsed: false,
      handCollapsed: false,
      boardCollapsed: false,
      boardZoom: 1,
      ignoreList: {},
      myColor: randomPlayerColor(),
      tableFilters: '',
      tableProfiles: {},
      tournamentProfiles: {},
      newTablePasswordJoin: '',
      draftSortBy: 'Color',
      draftPilesToggle: true,
      draftSortAscending: true,
      draftView: 'cardView',
      deckEditorGrids: { main: DECK_GRID_DEFAULTS, side: DECK_GRID_DEFAULTS },
      deckEditorSearchNames: true,
      deckEditorSearchTypes: true,
      deckEditorSearchRules: true,
      deckEditorSearchUnique: false,
      deckEditorSearchView: 'list',
      deckGenerator: DECK_GENERATOR_DEFAULTS,
      deckEditorSplits: DECK_EDITOR_SPLITS,
      lastDeckPath: null,
      userData: null,
      set: (key, value) => set({ [key]: value } as Partial<Prefs>),
      patch: (patch) => set(patch),
      upsertServer: (server) =>
        set((state) => ({
          servers: state.servers.some((s) => s.id === server.id)
            ? state.servers.map((s) => (s.id === server.id ? server : s))
            : [...state.servers, server],
        })),
      removeServer: (id) => set((state) => ({ servers: state.servers.filter((s) => s.id !== id) })),
    }),
    {
      name: 'archmage.prefs',
      version: 1,
      // an older save's keys that are no longer preferences (cardTilt, rememberPassword, password) are left behind
      merge: (persisted, current) => ({
        ...current,
        ...Object.fromEntries(Object.entries(persisted ?? {}).filter(([key]) => key in current)),
      }),
    },
  ),
);

// the first run's random colour is kept, not drawn again on every start
try {
  const stored = JSON.parse(localStorage.getItem('archmage.prefs') ?? '{}') as { state?: Partial<Prefs> };
  if (!stored.state?.myColor) usePrefs.getState().set('myColor', usePrefs.getState().myColor);
} catch {
  // no storage (tests): the colour lives for this session
}

// 1.2.5 kept the last login under a key of its own: carried over once, so its update logs back in
try {
  const old = localStorage.getItem('archmage.lastLogin');
  if (old) {
    localStorage.removeItem('archmage.lastLogin');
    if (!usePrefs.getState().resumeLogin)
      usePrefs.getState().set('resumeLogin', JSON.parse(old) as Prefs['resumeLogin']);
  }
} catch {
  // no storage, or not a login: nothing to carry over
}

/** Applies visual preferences to the document root. */
export function applyVisualPrefs(prefs: Pick<Prefs, 'uiScale' | 'reducedMotion'>): void {
  const root = document.documentElement;
  root.style.setProperty('--ui-scale', String(prefs.uiScale));
  root.dataset.reducedMotion = String(prefs.reducedMotion);
}

/** the longest user name the login and account forms take (Archmage's hosted server allows the same) */
export const MAX_USERNAME = 30;

/** the server chosen on the home screen (the one connected to, while online) */
export const currentServer = (prefs: Pick<Prefs, 'servers' | 'lastServerId'>): ServerEntry | undefined =>
  prefs.servers.find((s) => s.id === prefs.lastServerId);

/** its host, which keys the per-server lists (the ignore list); empty if there is none */
export const currentHost = (prefs: Pick<Prefs, 'servers' | 'lastServerId'>): string =>
  currentServer(prefs)?.host ?? '';

/**
 * Everyone has a built-in avatar: a new player gets a random one (rather than the server's default for all), as does
 * a saved one outside the built-in range. Run once at startup, after the saved preferences are read.
 */
export function ensureAvatar(): void {
  const { userData, set } = usePrefs.getState();
  if (isAvatarId(userData?.avatarId)) return;
  const avatarId = AVATAR_IDS[Math.floor(Math.random() * AVATAR_IDS.length)]!;
  set('userData', { ...(userData ?? {}), avatarId });
}
