/**
 * The New Tournament dialog's settings, saved profiles, pack choices, checks and the TournamentOptions they make
 * (NewTournamentDialog, docs/spec/client-behavior.md §3.2–3.4).
 */
import type {
  DeckCardLists,
  LimitedOptions,
  MatchBufferTime,
  MatchTimeLimit,
  PlayerType,
  SkillLevel,
  TournamentOptions,
  TournamentTypeView,
} from '@/bridge/types';
import { customMatchOptions, DEFAULT_TABLE, isLimitedDeckType, type CustomOptions } from './tableSettings';

export type DraftTiming = 'BEGINNER' | 'REGULAR' | 'PROFESSIONAL';
/** TimingOption without NONE, which the old combo left out */
export const DRAFT_TIMINGS: [DraftTiming, string][] = [
  ['BEGINNER', 'Beginner (x2.0)'],
  ['REGULAR', 'Regular (x1.5)'],
  ['PROFESSIONAL', 'Professional (x1.0)'],
];

export interface TournamentSettings extends CustomOptions {
  name: string;
  password: string;
  tournamentType: string;
  /** seats, you included; null = the type's default (4 for a draft, else 2) */
  players: number | null;
  /** each extra seat's type and AI skill */
  seatTypes: PlayerType[];
  seatSkills: number[];
  /** your deck, which the AIs play too (library path) */
  deck: string | null;
  /** constructed only; null = the server's first */
  gameType: string | null;
  deckType: string | null;
  timeLimit: MatchTimeLimit;
  bufferTime: MatchBufferTime;
  skill: SkillLevel;
  winsNeeded: number;
  rollback: boolean;
  rated: boolean;
  spectators: boolean;
  quitRatio: number;
  minimumRating: number;
  /** Swiss rounds (not for elimination) */
  rounds: number;
  /** limited: deck building time in minutes, 6–30 */
  constructionMinutes: number;
  /** one game with every player instead of matches */
  singleGame: boolean;
  /** one set code per booster, kept apart for sealed and draft like the old prefs */
  packsSealed: string[];
  packsDraft: string[];
  /** the pool for random / rich man / reshuffled drafts; null = every set with boosters */
  randomPacks: string[] | null;
  draftTiming: DraftTiming;
  draftCube: string | null;
  /** "Cube From Deck": the deck the cube is made from (library path) */
  cubeDeck: string | null;
}

export const DEFAULT_TOURNAMENT: TournamentSettings = {
  name: 'Tournament',
  password: '',
  tournamentType: 'Sealed Elimination',
  players: null,
  seatTypes: [],
  seatSkills: [],
  deck: null,
  gameType: null,
  deckType: null,
  timeLimit: 'MIN__25',
  bufferTime: 'NONE',
  skill: 'CASUAL',
  winsNeeded: 2,
  rollback: true,
  rated: false,
  spectators: true,
  quitRatio: 100,
  minimumRating: 0,
  rounds: 2,
  constructionMinutes: 10,
  singleGame: false,
  packsSealed: [],
  packsDraft: [],
  randomPacks: null,
  draftTiming: 'BEGINNER',
  draftCube: null,
  cubeDeck: null,
  freeMulligans: DEFAULT_TABLE.freeMulligans,
  mulliganType: DEFAULT_TABLE.mulliganType,
  customLife: DEFAULT_TABLE.customLife,
  life: DEFAULT_TABLE.life,
  customHandSize: DEFAULT_TABLE.customHandSize,
  handSize: DEFAULT_TABLE.handSize,
  planechase: DEFAULT_TABLE.planechase,
  emblems: DEFAULT_TABLE.emblems,
  perPlayerEmblems: DEFAULT_TABLE.perPlayerEmblems,
  globalEmblems: DEFAULT_TABLE.globalEmblems,
};

export const CONSTRUCTION_MIN = 6;
export const CONSTRUCTION_MAX = 30;
const CUBE_FROM_DECK = 'Cube From Deck';
const MAX_WORKABLE_PLAYERS = 6;
const WORKABLE: PlayerType[] = ['HUMAN', 'COMPUTER_MAD', 'COMPUTER_MONTE_CARLO'];

/** a saved profile over the defaults; a construction time outside 6–30 minutes loads as 6 */
export function loadTournamentProfile(saved: Partial<TournamentSettings> | undefined): TournamentSettings {
  const s = { ...DEFAULT_TOURNAMENT, ...saved };
  if (s.constructionMinutes < CONSTRUCTION_MIN || s.constructionMinutes > CONSTRUCTION_MAX)
    s.constructionMinutes = CONSTRUCTION_MIN;
  return s;
}

/** the player count, clamped to the type (getCompatiblePlayersCount) */
export function tournamentPlayers(type: TournamentTypeView | undefined, s: TournamentSettings): number {
  const wanted = s.players ?? (type?.draft ? 4 : 2);
  if (!type) return wanted;
  return Math.min(type.maxPlayers, Math.max(type.minPlayers, wanted));
}

/** an extra seat's type: the saved one when the server still offers it, else Human */
export function tournamentSeatType(
  s: TournamentSettings,
  seat: number,
  serverTypes: PlayerType[],
): PlayerType {
  const saved = s.seatTypes[seat];
  return saved && serverTypes.includes(saved) ? saved : 'HUMAN';
}

/** changing a seat's type sets the same type on every seat below it (playerActionPerformed) */
export function cascade<T>(values: T[], index: number, value: T): T[] {
  return values.map((v, i) => (i >= index ? value : v));
}

/** at least 3 Swiss rounds for more than 4 players (setNumberOfSwissRoundsMin) */
export const tournamentRounds = (s: TournamentSettings, players: number) =>
  Math.max(s.rounds, players > 4 ? 3 : 2);

/** how the limited pool is chosen; null for constructed */
export function poolKind(type: TournamentTypeView | undefined): 'cube' | 'random' | 'packs' | null {
  if (!type?.limited) return null;
  if (type.cubeBooster) return 'cube';
  if (type.random || type.richMan || type.reshuffled) return 'random';
  return 'packs';
}

/** one set per booster: the saved ones the list still has, else the newest set */
export function packsFor(type: TournamentTypeView, s: TournamentSettings, sets: string[]): string[] {
  const saved = type.draft ? s.packsDraft : s.packsSealed;
  return Array.from({ length: type.numBoosters }, (_, i) =>
    saved[i] && sets.includes(saved[i]!) ? saved[i]! : (sets[0] ?? ''),
  );
}

/**
 * The random pool's set codes: random and rich man take the chosen sets shuffled and cut to 3 per player (rich man:
 * 36), with a note when that drops some; reshuffled takes them all.
 */
export function randomPool(
  type: TournamentTypeView,
  selected: string[],
  players: number,
  random: () => number = Math.random,
): { codes: string[]; note: string | null } {
  if (!type.random && !type.richMan) return { codes: [...selected], note: null };
  const shuffled = [...selected];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  const max = type.richMan ? 36 : 3 * players;
  if (shuffled.length <= max) return { codes: shuffled, note: null };
  return {
    codes: shuffled.slice(0, max),
    note: `More sets were selected than needed. ${max} sets will be randomly chosen.`,
  };
}

export const isCubeFromDeck = (cube: string | null) => Boolean(cube?.startsWith(CUBE_FROM_DECK));

/** btnOkActionPerformed's checks (the same ones; the messages say what to change, and where) */
export function checkTournament(
  type: TournamentTypeView,
  s: TournamentSettings,
  extras: { codes: string[]; playerTypes: PlayerType[]; cubeCards: number },
): string | null {
  if ((type.random || type.richMan || type.reshuffled) && extras.codes.length < 1)
    return 'Choose at least one set for the pool on the Boosters page.';
  if (s.singleGame) {
    const workable = extras.playerTypes.filter((p) => WORKABLE.includes(p)).length;
    if (workable > MAX_WORKABLE_PLAYERS)
      return `One game, everyone seats at most ${MAX_WORKABLE_PLAYERS} people and computer players, and this tournament has ${workable}. Remove seats on the Seats page, or turn off One game, everyone on the Matches page.`;
  }
  // the cube name only goes into the options for a cube type (getTournamentOptions); a cube left chosen from an
  // earlier cube draft never stops a set draft
  if (type.draft && type.cubeBooster && s.draftCube?.includes(CUBE_FROM_DECK) && extras.cubeCards === 0)
    return 'The cube from a deck has no cards. On the Cube page, choose Cube From Deck again and pick a deck file with cards in it.';
  return null;
}

/** DraftOptions over JSON: the bridge makes a DraftOptions of anything with a timing, and a Deck of the cube cards */
type WireLimitedOptions = LimitedOptions & { timing?: DraftTiming; cubeFromDeckCards?: DeckCardLists | null };

/**
 * getTournamentOptions over the engine's own TournamentOptions (new TournamentOptions(name, "", singleGame)). Fields
 * it never set keep the engine defaults: matchOptions' name, spectators, password, quit ratio and rating.
 */
export function toTournamentOptions(
  base: TournamentOptions,
  s: TournamentSettings,
  x: {
    type: TournamentTypeView;
    seatTypes: PlayerType[];
    banned: string[];
    /** the resolved set codes for a limited pool */
    codes: string[];
    gameType: string;
    deckType: string;
    cubeDeck: DeckCardLists | null;
    jumpstartPacks: string | null;
  },
): TournamentOptions {
  const { type } = x;
  const limited: WireLimitedOptions = {
    sets: [],
    constructionTime: 0,
    // null unless a cube is chosen; constructed clears it to "" (getTournamentOptions)
    draftCubeName: null as unknown as string,
    draftCube: null as unknown as LimitedOptions['draftCube'],
    numberBoosters: 0,
    isRandom: false,
    isReshuffled: false,
    isRichMan: false,
    cubeFromDeck: null as unknown as LimitedOptions['cubeFromDeck'],
    jumpstartPacks: null as unknown as string,
    isJumpstart: false,
    ...(type.draft ? { timing: s.draftTiming } : {}),
  };
  const match = { ...base.matchOptions };
  if (type.limited) {
    limited.constructionTime = s.constructionMinutes * 60;
    limited.isRandom = type.random;
    limited.isReshuffled = type.reshuffled;
    limited.isRichMan = type.richMan;
    limited.isJumpstart = type.jumpstart;
    if (type.jumpstart && x.jumpstartPacks != null) limited.jumpstartPacks = x.jumpstartPacks;
    if (type.cubeBooster) {
      limited.draftCubeName = s.draftCube ?? '';
      if (x.cubeDeck) limited.cubeFromDeckCards = x.cubeDeck;
    } else {
      limited.sets = x.codes;
    }
    match.deckType = 'Limited';
    match.gameType = 'Two Player Duel';
    match.limited = true;
  } else {
    limited.draftCubeName = '';
    match.deckType = x.deckType;
    match.gameType = x.gameType;
    match.limited = isLimitedDeckType(x.deckType);
  }
  Object.assign(match, {
    bannedUsers: x.banned,
    matchTimeLimit: s.timeLimit,
    matchBufferTime: s.bufferTime,
    skillLevel: s.skill,
    // a single game with everyone is one win (applyNewPlayersCount)
    winsNeeded: s.singleGame ? 1 : s.winsNeeded,
    attackOption: 'MULTIPLE',
    range: 'ALL',
    rollbackTurnsAllowed: s.rollback,
    rated: s.rated,
    ...customMatchOptions(s),
  });
  return {
    ...base,
    name: s.name,
    tournamentType: type.name,
    password: s.password,
    playerTypes: ['HUMAN', ...x.seatTypes],
    watchingAllowed: s.spectators,
    quitRatio: s.quitRatio,
    minimumRating: s.minimumRating,
    numberRounds: type.elimination ? base.numberRounds : tournamentRounds(s, x.seatTypes.length + 1),
    limitedOptions: limited,
    matchOptions: match,
  };
}
