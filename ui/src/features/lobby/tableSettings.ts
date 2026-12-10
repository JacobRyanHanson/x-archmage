/**
 * The New Table dialog's settings, their defaults and saved profiles, the deck/game type checks, and the
 * MatchOptions they make (NewTableDialog + CustomOptionsDialog, docs/spec/client-behavior.md §3.1, §3.3, §3.4).
 */
import type {
  GameTypeView,
  MatchBufferTime,
  MatchOptions,
  MatchTimeLimit,
  MulliganType,
  MultiplayerAttackOption,
  PlayerType,
  RangeOfInfluence,
  SkillLevel,
} from '@/bridge/types';

export interface TableSettings {
  name: string;
  password: string;
  gameType: string;
  deckType: string;
  /** seats, you included */
  players: number;
  /** each extra seat's type, skill and deck (library path; null = the seat before's deck) */
  seatTypes: PlayerType[];
  seatSkills: number[];
  seatDecks: (string | null)[];
  /** your deck (library path) */
  deck: string | null;
  timeLimit: MatchTimeLimit;
  bufferTime: MatchBufferTime;
  skill: SkillLevel;
  winsNeeded: number;
  rollback: boolean;
  spectators: boolean;
  rated: boolean;
  quitRatio: number;
  minimumRating: number;
  edhPowerLevel: number;
  // custom options
  freeMulligans: number;
  mulliganType: MulliganType;
  customLife: boolean;
  life: number;
  customHandSize: boolean;
  handSize: number;
  planechase: boolean;
  emblems: boolean;
  perPlayerEmblems: string | null;
  globalEmblems: string | null;
}

/** the values a fresh profile loads ("default", NewTableDialog.onLoadSettings) */
export const DEFAULT_TABLE: TableSettings = {
  name: 'Game',
  password: '',
  gameType: 'Two Player Duel',
  deckType: 'Limited',
  players: 2,
  seatTypes: [],
  seatSkills: [],
  seatDecks: [],
  deck: null,
  timeLimit: 'MIN__25',
  bufferTime: 'NONE',
  skill: 'CASUAL',
  winsNeeded: 2,
  rollback: true,
  spectators: true,
  rated: false,
  quitRatio: 100,
  minimumRating: 0,
  edhPowerLevel: 0,
  freeMulligans: 0,
  mulliganType: 'GAME_DEFAULT',
  customLife: false,
  life: 20,
  customHandSize: false,
  handSize: 7,
  planechase: false,
  emblems: false,
  perPlayerEmblems: null,
  globalEmblems: null,
};

/** "last" is saved on Create and loaded on open; "1" and "2" are the Save / Load slots */
export type TableProfile = 'last' | '1' | '2';

/** a saved profile over the defaults (older saves may lack newer fields) */
export function loadProfile(saved: Partial<TableSettings> | undefined): TableSettings {
  return { ...DEFAULT_TABLE, ...saved };
}

export const TIME_LIMITS: [MatchTimeLimit, string][] = [
  ['NONE', 'None'],
  ['MIN___5', '5 minutes'],
  ['MIN__10', '10 minutes'],
  ['MIN__15', '15 minutes'],
  ['MIN__20', '20 minutes'],
  ['MIN__25', '25 minutes'],
  ['MIN__30', '30 minutes'],
  ['MIN__35', '35 minutes'],
  ['MIN__40', '40 minutes'],
  ['MIN__45', '45 minutes'],
  ['MIN__50', '50 minutes'],
  ['MIN__55', '55 minutes'],
  ['MIN__60', '60 minutes'],
  ['MIN__90', '90 minutes'],
  ['MIN_120', '120 minutes'],
];
export const BUFFER_TIMES: [MatchBufferTime, string][] = [
  ['NONE', 'None'],
  ['SEC__01', '1 second'],
  ['SEC__02', '2 seconds'],
  ['SEC__03', '3 seconds'],
  ['SEC__05', '5 seconds'],
  ['SEC__10', '10 seconds'],
  ['SEC__15', '15 seconds'],
  ['SEC__20', '20 seconds'],
  ['SEC__25', '25 seconds'],
  ['SEC__30', '30 seconds'],
];
export const SKILL_LEVELS: [SkillLevel, string][] = [
  ['BEGINNER', 'Beginner'],
  ['CASUAL', 'Casual'],
  ['SERIOUS', 'Serious'],
];

export const MULLIGANS: [MulliganType, string][] = [
  ['GAME_DEFAULT', 'Game default'],
  ['VANCOUVER', 'Vancouver'],
  ['PARIS', 'Paris'],
  ['LONDON', 'London'],
  ['SMOOTHED_LONDON', 'Smoothed London'],
  ['CANADIAN_HIGHLANDER', 'Canadian Highlander'],
];
export const RANGES: [RangeOfInfluence, string][] = [
  ['ONE', 'Range one'],
  ['TWO', 'Range two'],
  ['ALL', 'Range all'],
];
export const ATTACKS: [MultiplayerAttackOption, string][] = [
  ['MULTIPLE', 'Attack multiple players'],
  ['LEFT', 'Attack left player only'],
  ['RIGHT', 'Attack right player only'],
];
export const PLAYER_TYPE_NAMES: Record<PlayerType, string> = {
  HUMAN: 'Human',
  COMPUTER_MAD: 'Computer - mad',
  COMPUTER_MONTE_CARLO: 'Computer - monte carlo',
  COMPUTER_DRAFT_BOT: 'Computer - draftbot',
};

/** "Computer 2", "Computer 3"… for an AI seat (seat 0 = the first extra seat, "Player 2") */
export const seatName = (seat: number) => `Computer ${seat + 2}`;

/**
 * Extra seat `seat`'s type: the saved one, else (ClientDefaultSettings.otherPlayerIndex) the server's second
 * type, clamped to its list.
 */
export function seatType(settings: TableSettings, seat: number, serverTypes: PlayerType[]): PlayerType {
  const saved = settings.seatTypes[seat];
  if (saved && serverTypes.includes(saved)) return saved;
  return serverTypes[Math.min(1, serverTypes.length - 1)] ?? 'HUMAN';
}

/** an AI seat's deck: its own, else the seat before's, back to yours (NewTableDialog.createPlayers) */
export function seatDeck(settings: TableSettings, seat: number): string | null {
  for (let i = seat; i >= 0; i--) {
    const deck = settings.seatDecks[i];
    if (deck) return deck;
  }
  return settings.deck;
}

const COMMANDER_DECKS = [
  'Variant Magic - Commander',
  'Variant Magic - Duel Commander',
  'Variant Magic - MTGO 1v1 Commander',
  'Variant Magic - Centurion Commander',
  'Variant Magic - Penny Dreadful Commander',
];

/** a deck type as the messages name it ("Variant Magic - Duel Brawl" → "Duel Brawl") */
const deckTypeName = (deckType: string) => deckType.replace(/^Variant Magic - /, '');
const either = (names: string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : (names[0] ?? '');

/** the game types that take each variant's decks, and the deck types each variant's games take */
const VARIANTS: { name: string; decks: string[]; games: string[]; gamePrefix: string; takes: string[] }[] = [
  {
    name: 'Commander',
    decks: COMMANDER_DECKS,
    gamePrefix: 'Commander',
    games: ['Commander Two Player Duel', 'Commander Free For All'],
    takes: [...COMMANDER_DECKS, 'Variant Magic - Freeform Commander'],
  },
  {
    name: 'Freeform Commander',
    decks: ['Variant Magic - Freeform Commander'],
    gamePrefix: 'Freeform Commander',
    games: ['Freeform Commander Two Player Duel', 'Freeform Commander Free For All'],
    takes: ['Variant Magic - Freeform Commander'],
  },
  {
    name: 'Freeform Unlimited Commander',
    decks: ['Variant Magic - Freeform Unlimited Commander'],
    gamePrefix: 'Freeform Unlimited Commander',
    games: ['Freeform Unlimited Commander'],
    takes: ['Variant Magic - Freeform Unlimited Commander'],
  },
  {
    name: 'Brawl',
    decks: ['Variant Magic - Brawl', 'Variant Magic - Duel Brawl'],
    gamePrefix: 'Brawl',
    games: ['Brawl Two Player Duel', 'Brawl Free For All'],
    takes: ['Variant Magic - Brawl', 'Variant Magic - Duel Brawl'],
  },
  {
    name: 'Tiny Leaders',
    decks: ['Variant Magic - Tiny Leaders'],
    gamePrefix: 'Tiny Leaders',
    games: ['Tiny Leaders Two Player Duel'],
    takes: ['Variant Magic - Tiny Leaders'],
  },
  {
    name: 'Momir Basic',
    decks: ['Variant Magic - Momir Basic'],
    gamePrefix: 'Momir Basic',
    games: [],
    takes: [],
  },
  {
    name: 'Oathbreaker',
    decks: ['Variant Magic - Oathbreaker'],
    gamePrefix: 'Oathbreaker',
    games: ['Oathbreaker Two Player Duel', 'Oathbreaker Free For All'],
    takes: ['Variant Magic - Oathbreaker'],
  },
];

/**
 * NewTableDialog.checkMatchOptions: a deck type that needs its game type, and the other way round (the same checks;
 * the messages say what to change)
 */
export function checkTable(deckType: string, gameType: string): string | null {
  for (const v of VARIANTS)
    if (v.decks.includes(deckType) && !gameType.startsWith(v.gamePrefix))
      return `${gameType} can't use ${deckTypeName(deckType)} decks. Set Game type to ${
        v.games.length ? either(v.games) : `a ${v.name} game type`
      }, or choose another deck type.`;
  for (const v of VARIANTS)
    if (v.games.includes(gameType) && !v.takes.includes(deckType))
      return `${gameType} needs ${v.name} decks. Set Deck type to ${either(
        v.takes.map(deckTypeName),
      )}, or choose another game type.`;
  return null;
}

/** the number of players a game type allows, the saved count clamped into it */
export function playersFor(type: GameTypeView | undefined, saved: number): number {
  if (!type) return saved;
  return Math.min(type.maxPlayers, Math.max(type.minPlayers, saved));
}

/**
 * NewTableDialog.getMatchOptions over the engine's own MatchOptions (from the bridge, so every field the dialog
 * doesn't set keeps the engine default). Emblem cards are filled in by the caller from the chosen decks.
 */
export function toMatchOptions(
  base: MatchOptions,
  s: TableSettings,
  extras: {
    seatTypes: PlayerType[];
    range: RangeOfInfluence;
    attack: MultiplayerAttackOption;
    banned: string[];
  },
): MatchOptions {
  return {
    ...base,
    playerTypes: ['HUMAN', ...extras.seatTypes],
    deckType: s.deckType,
    matchTimeLimit: s.timeLimit,
    matchBufferTime: s.bufferTime,
    attackOption: extras.attack,
    skillLevel: s.skill,
    range: extras.range,
    winsNeeded: s.winsNeeded,
    rollbackTurnsAllowed: s.rollback,
    spectatorsAllowed: s.spectators,
    rated: s.rated,
    password: s.password,
    quitRatio: s.quitRatio,
    minimumRating: s.minimumRating,
    edhPowerLevel: s.edhPowerLevel,
    bannedUsers: extras.banned,
    limited: isLimitedDeckType(s.deckType),
    ...customMatchOptions(s),
  };
}

/** limited-style sideboarding: Limited decks, and Freeform Unlimited Commander for its unlimited basics */
export const isLimitedDeckType = (deckType: string) =>
  deckType.startsWith('Limited') || deckType.startsWith('Variant Magic - Freeform Unlimited Commander');

/** the custom options both dialogs share (CustomOptionsDialog) */
export type CustomOptions = Pick<
  TableSettings,
  | 'freeMulligans'
  | 'mulliganType'
  | 'customLife'
  | 'life'
  | 'customHandSize'
  | 'handSize'
  | 'planechase'
  | 'emblems'
  | 'perPlayerEmblems'
  | 'globalEmblems'
>;

/** CustomOptionsDialog.writeMatchOptionsTo, less the emblem cards (the caller loads those from their decks) */
export function customMatchOptions(s: CustomOptions): Partial<MatchOptions> {
  return {
    freeMulligans: s.freeMulligans,
    mulliganType: s.mulliganType,
    customStartLifeEnabled: s.customLife,
    customStartLife: s.life,
    customStartHandSizeEnabled: s.customHandSize,
    customStartHandSize: s.handSize,
    planeChase: s.planechase,
  };
}

/** a number field's text, rounded (or as `round` says, e.g. Math.floor) and kept inside its range */
export const clampInput = (
  raw: string,
  min: number,
  max: number,
  round: (n: number) => number = Math.round,
) => Math.min(max, Math.max(min, round(Number(raw) || 0)));

/** "Custom options (N)": how many custom options differ from their defaults */
export function customCount(s: CustomOptions): number {
  return [
    s.freeMulligans !== 0,
    s.mulliganType !== 'GAME_DEFAULT',
    s.customLife,
    s.customHandSize,
    s.planechase,
    s.emblems,
  ].filter(Boolean).length;
}
