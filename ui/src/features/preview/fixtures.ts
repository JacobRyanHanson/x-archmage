/**
 * A realistic mid-game GameSession for previews and design-doc screenshots: combat on turn 7, a spell on the
 * stack, playable cards in hand, counters, an aura, a planeswalker and a named exile zone.
 */
import type { CardView, GameView, PermanentView, PlayableObjectStats, PlayerView } from '@/bridge/types';
import type { GameSession, LogEntry } from '@/state/games';
import { logActor } from '@/state/logActor';
import { PRINTINGS, type PrintingName } from './printings';

let seq = 0;
const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

const COLOR_OF: Record<string, keyof CardView['color']> = {
  W: 'white',
  U: 'blue',
  B: 'black',
  R: 'red',
  G: 'green',
};

export function fixtureCard(name: PrintingName, extra: Partial<CardView> = {}): CardView {
  const p = PRINTINGS[name];
  const color = { white: false, blue: false, black: false, red: false, green: false };
  for (const m of p.cost.matchAll(/\{([WUBRG])\}/g)) color[COLOR_OF[m[1]!]!] = true;
  const creature = (p.types as readonly string[]).includes('CREATURE');
  return {
    id: uid(),
    parentId: '',
    name,
    displayName: name,
    displayFullName: name,
    expansionSetCode: p.set,
    cardNumber: p.number,
    imageFileName: '',
    imageNumber: 0,
    rules: [...p.rules],
    power: creature ? p.power : '',
    toughness: creature ? p.toughness : '',
    loyalty: p.loyalty ?? '',
    defense: '',
    startingLoyalty: p.loyalty ?? '',
    startingDefense: '',
    cardTypes: [...p.types] as CardView['cardTypes'],
    subTypes: p.subtypes.map((s) => s.toUpperCase().replace(/[^A-Z]/g, '_')) as CardView['subTypes'],
    superTypes: [],
    color,
    frameColor: color,
    manaCostLeftStr: p.cost ? [p.cost] : [],
    manaCostRightStr: [],
    manaValue: 0,
    counters: [],
    cardIcons: [],
    targets: [],
    originalPower: { baseValue: Number(p.power), modifiedBaseValue: 0, boostedValue: 0, cardValue: '' },
    originalToughness: {
      baseValue: Number(p.toughness),
      modifiedBaseValue: 0,
      boostedValue: 0,
      cardValue: '',
    },
    isAbility: false,
    isToken: false,
    ...extra,
  } as unknown as CardView;
}

export function permanent(name: PrintingName, extra: Partial<PermanentView> = {}): PermanentView {
  return {
    ...fixtureCard(name),
    tapped: false,
    flipped: false,
    phasedIn: true,
    summoningSickness: false,
    damage: 0,
    attachments: [],
    controlled: true,
    copy: false,
    ...extra,
  } as PermanentView;
}

export const byId = <T extends { id: string }>(items: T[]) => Object.fromEntries(items.map((i) => [i.id, i]));
export const playable = (other = 0): PlayableObjectStats =>
  ({
    basicManaAbilities: [],
    basicPlayAbilities: [],
    basicCastAbilities: [{}],
    other: Array.from({ length: other }, () => ({})),
  }) as unknown as PlayableObjectStats;

const steps = (on: boolean) => ({
  upkeep: on,
  draw: on,
  main1: on,
  beforeCombat: on,
  endOfCombat: on,
  main2: on,
  endOfTurn: on,
});

function player(name: string, extra: Partial<PlayerView>): PlayerView {
  return {
    playerId: uid(),
    name,
    controlled: false,
    isHuman: true,
    life: 20,
    counters: [],
    wins: 0,
    winsNeeded: 2,
    libraryCount: 40,
    handCount: 4,
    isActive: false,
    hasPriority: false,
    timerActive: false,
    hasLeft: false,
    manaPool: { red: 0, green: 0, blue: 0, white: 0, black: 0, colorless: 0 },
    graveyard: {},
    exile: {},
    sideboard: {},
    helperCards: {},
    battlefield: {},
    topCard: null as never,
    userData: {
      // a stable avatar per name (10..32)
      avatarId: 10 + ([...name].reduce((h, c) => h + c.charCodeAt(0), 0) % 23),
      allowRequestShowHandCards: true,
      userSkipPrioritySteps: {
        yourTurn: steps(true),
        opponentTurn: { ...steps(true), upkeep: false, draw: false },
      },
    } as never,
    commandList: [],
    attachments: [],
    statesSavedSize: 0,
    priorityTimeSavedTimeMs: 0,
    priorityTimeLeftSecs: 1500,
    bufferTimeLeft: 0,
    passedTurn: false,
    passedUntilEndOfTurn: false,
    passedUntilNextMain: false,
    passedUntilStackResolved: false,
    passedAllTurns: false,
    passedUntilEndStepBeforeMyTurn: false,
    monarch: false,
    initiative: false,
    designationNames: [],
    ...extra,
  } as PlayerView;
}

/** a preview game: the session, and the log the store keeps beside it (useGames' `logs`) */
export type PreviewSession = GameSession & { log: LogEntry[] };

/**
 * A card as the game log names it (GameLog.getColoredObjectIdName): in its colour, its id for the card on hover; `withId`
 * adds the short id after it, as a choice's rows show it.
 */
export function logName(card: { id: string; name: string; color: CardView['color'] }, withId = false) {
  const c = card.color;
  const hex = c.white
    ? '#e8e0c8'
    : c.blue
      ? '#5aa8f0'
      : c.black
        ? '#a48fb8'
        : c.red
          ? '#f26d6d'
          : c.green
            ? '#4db877'
            : '#c8c3b8';
  const name = `<font color="${hex}" object_id="${card.id}">${card.name}</font>`;
  return withId ? `${name} [${card.id.slice(0, 3)}]` : name;
}

export function previewGame(): PreviewSession {
  seq = 0;
  // --- me (Selesnya) ---
  const rancor = permanent('Rancor', { attachedTo: '', attachedToPermanent: true });
  const goyf = permanent('Tarmogoyf', {
    power: '6',
    toughness: '6',
    counters: [{ name: '+1/+1', count: 2 }],
    attachments: [rancor.id],
  });
  rancor.attachedTo = goyf.id;
  // the engine's hint lines below the rules (CardHintsHelperDialog shows them)
  goyf.rules = [
    ...goyf.rules,
    '<br/><hintstart/>',
    'Card types in all graveyards: 4 (creature, instant, land, sorcery)',
  ];
  const angel = permanent('Serra Angel', { tapped: false });
  const baneslayer = permanent('Baneslayer Angel', { summoningSickness: true });
  const elves = permanent('Llanowar Elves', { tapped: true });
  const birds = permanent('Birds of Paradise');
  const forests = [
    permanent('Forest', { tapped: true }),
    permanent('Forest', { tapped: true }),
    permanent('Forest'),
    permanent('Forest'),
  ];
  const plains = [permanent('Plains', { tapped: true }), permanent('Plains')];
  const wastes = permanent('Llanowar Wastes');
  const solRing = permanent('Sol Ring');
  // transformed: its other side (secondCardFace) is the front it came from
  const maze = permanent('Mycoid Maze', {
    secondCardFace: fixtureCard('Twists and Turns'),
    transformable: true,
  });
  const meBattlefield = [
    goyf,
    rancor,
    angel,
    baneslayer,
    elves,
    birds,
    ...forests,
    ...plains,
    wastes,
    solRing,
    maze,
  ];

  // --- opponent (Izzet) ---
  const snap = permanent('Snapcaster Mage', { controlled: false });
  const dragon = permanent('Shivan Dragon', { controlled: false, damage: 2 });
  const jace = permanent('Jace, the Mind Sculptor', {
    controlled: false,
    loyalty: '4',
    counters: [{ name: 'loyalty', count: 4 }],
  });
  const goblin = permanent('Goblin Guide', { controlled: false, tapped: true });
  const islands = [
    permanent('Island', { tapped: true }),
    permanent('Island', { tapped: true }),
    permanent('Island'),
    permanent('Island'),
  ];
  const mountains = [permanent('Mountain', { tapped: true }), permanent('Mountain')];
  const oppBattlefield = [snap, dragon, jace, goblin, ...islands, ...mountains];

  const me = player('Archmage', {
    isActive: true,
    hasPriority: true,
    life: 17,
    handCount: 6,
    libraryCount: 41,
    wins: 1,
    statesSavedSize: 1,
    timerActive: true,
    manaPool: { red: 0, green: 1, blue: 0, white: 0, black: 0, colorless: 0 },
    battlefield: byId(meBattlefield),
    graveyard: byId([fixtureCard('Swords to Plowshares'), fixtureCard('Lightning Helix')]),
    passedUntilStackResolved: false,
  });
  const opp = player('Mizzix', {
    life: 11,
    handCount: 3,
    libraryCount: 38,
    counters: [{ name: 'poison', count: 2 }],
    monarch: true,
    battlefield: byId(oppBattlefield),
    graveyard: byId([fixtureCard('Counterspell'), fixtureCard('Brainstorm'), fixtureCard('Mana Leak')]),
  });

  const growth = fixtureCard('Giant Growth', { playableStats: playable() });
  const path = fixtureCard('Path to Exile', { playableStats: playable() });
  const hand = [
    growth,
    path,
    fixtureCard('Wrath of God'),
    fixtureCard('Thragtusk'),
    fixtureCard('Craterhoof Behemoth'),
    fixtureCard('Twists and Turns', { secondCardFace: fixtureCard('Mycoid Maze'), transformable: true }),
  ];
  const bolt = fixtureCard('Lightning Bolt', { targets: [angel.id] });

  const canPlay: Record<string, PlayableObjectStats> = {
    [growth.id]: playable(),
    [path.id]: playable(),
    [birds.id]: playable(),
    [forests[2]!.id]: playable(),
    [forests[3]!.id]: playable(),
    [plains[1]!.id]: playable(),
    [wastes.id]: playable(),
    [solRing.id]: playable(),
    [goyf.id]: playable(1),
  };

  const game: GameView = {
    priorityTime: 1800,
    bufferTime: 0,
    players: [me, opp],
    myPlayerId: me.playerId,
    myHand: byId(hand),
    myHelperEmblems: {},
    canPlayObjects: { objects: canPlay },
    opponentHands: {},
    watchedHands: {},
    stack: byId([bolt]),
    exiles: [],
    revealed: [],
    lookedAt: [],
    companion: [],
    combat: [
      {
        attackers: byId([angel]),
        blockers: {},
        isBlocked: false,
        defenderName: opp.name,
        defenderId: opp.playerId,
      },
      {
        attackers: byId([goyf]),
        blockers: byId([snap]),
        isBlocked: true,
        defenderName: jace.name,
        defenderId: jace.id,
      },
    ],
    phase: 'COMBAT',
    step: 'DECLARE_BLOCKERS',
    activePlayerId: me.playerId,
    activePlayerName: me.name,
    priorityPlayerName: me.name,
    turn: 7,
    special: false,
    rollbackTurnsAllowed: true,
    totalErrorsCount: 0,
    totalEffectsCount: 0,
    gameCycle: 0,
  } as GameView;

  const now = '21:14';
  return {
    gameId: 'preview-game',
    playerId: me.playerId,
    tableId: null,
    parentTableId: null,
    chatId: 'preview-chat',
    mode: 'play',
    messageId: 42,
    game,
    showPlayable: true,
    options: { secondMessage: 'Lightning Bolt targets Serra Angel' },
    targets: null,
    feedback: { mode: 'SELECT', message: 'Play instants and activated abilities', messageId: 42 },
    dialog: null,
    over: null,
    // negative ids: the lines a live game adds (games.logId, from 1) are always newer
    log: attribute(game, [
      {
        id: -1,
        time: now,
        turnInfo: 'T6',
        username: null,
        message: `Mizzix casts <font color="#5aa8f0" object_id="${snap.id}">Snapcaster Mage</font> [${snap.id.slice(0, 3)}]`,
        type: 'GAME',
        color: null,
      },
      {
        id: -2,
        time: now,
        turnInfo: 'T7',
        username: null,
        message: 'Archmage draws a card',
        type: 'GAME',
        color: null,
      },
      {
        id: -3,
        time: now,
        turnInfo: 'T7',
        username: null,
        message: `Archmage casts <font color="#4db877" object_id="${rancor.id}">Rancor</font> targeting <font color="#4db877" object_id="${goyf.id}">Tarmogoyf</font>`,
        type: 'GAME',
        color: null,
      },
      {
        id: -4,
        time: now,
        turnInfo: 'T7',
        username: 'Mizzix',
        message:
          'nice [[<font color="#4db877" object_id="00000000-0000-0000-0000-00000000000a" alternative_name="Tarmogoyf">Tarmogoyf</font>]]',
        type: 'TALK',
        color: null,
      },
      {
        id: -41,
        time: now,
        turnInfo: 'T7',
        username: 'Archmage',
        message: 'thanks, it has been carrying',
        type: 'TALK',
        color: null,
      },
      {
        id: -42,
        time: now,
        turnInfo: null,
        username: null,
        message: 'Lyra is now watching the game',
        type: 'STATUS',
        color: null,
      },
      {
        id: -5,
        time: now,
        turnInfo: 'T7',
        username: null,
        message: `Archmage attacks with ${logName(angel)} and ${logName(goyf)}`,
        type: 'GAME',
        color: null,
      },
      {
        id: -6,
        time: now,
        turnInfo: 'T7',
        username: null,
        message: `${logName(snap)} blocks ${logName(goyf)}`,
        type: 'GAME',
        color: null,
      },
      {
        id: -7,
        time: now,
        turnInfo: 'T7',
        username: null,
        message: `Mizzix casts ${logName(bolt)} targeting ${logName(angel)}`,
        type: 'GAME',
        color: null,
      },
    ]),
  };
}

const EXTRA_OPPONENTS: { name: string; life: number; cards: [PrintingName, Partial<PermanentView>?][] }[] = [
  {
    name: 'Lyra',
    life: 23,
    cards: [
      ['Serra Angel'],
      ['Baneslayer Angel', { tapped: true }],
      ['Plains'],
      ['Plains', { tapped: true }],
      ['Plains', { tapped: true }],
      ['Swords to Plowshares' as PrintingName],
    ],
  },
  {
    name: 'Krenko',
    life: 8,
    cards: [
      ['Goblin Guide'],
      ['Goblin Guide', { tapped: true }],
      ['Shivan Dragon'],
      ['Mountain'],
      ['Mountain'],
      ['Mountain', { tapped: true }],
      ['Sol Ring'],
    ],
  },
  {
    name: 'Yisan',
    life: 31,
    cards: [
      ['Thragtusk'],
      ['Craterhoof Behemoth'],
      ['Elvish Mystic'],
      ['Llanowar Elves'],
      ['Birds of Paradise'],
      ['Forest'],
      ['Forest'],
      ['Forest'],
      ['Forest', { tapped: true }],
      ['Forest', { tapped: true }],
      ['Rancor'],
    ],
  },
];

/** The duel fixture plus extra opponents (2–7 players) for the multiplayer layout. */
export function previewMultiplayer(players: number): PreviewSession {
  const session = previewGame();
  const game = session.game!;
  const extra: PlayerView[] = [];
  for (let i = 0; i < players - 2; i++) {
    const spec = EXTRA_OPPONENTS[i % EXTRA_OPPONENTS.length]!;
    const permanents = spec.cards
      .filter(([name]) => !(PRINTINGS[name].types as readonly string[]).includes('INSTANT'))
      .map(([name, extraProps]) => permanent(name, { controlled: false, ...extraProps }));
    extra.push(
      player(i < EXTRA_OPPONENTS.length ? spec.name : `${spec.name} ${i + 1}`, {
        life: spec.life,
        handCount: 2 + i,
        battlefield: byId(permanents),
        graveyard: byId([fixtureCard('Lightning Bolt')]),
      }),
    );
  }
  return { ...session, game: { ...game, players: [...game.players, ...extra] } };
}

/** the preview log gets the same actor labels the live log computes as lines arrive */
function attribute(game: GameView, entries: LogEntry[]): LogEntry[] {
  return entries.map((e) => ({
    ...e,
    actor: e.type === 'GAME' ? logActor('preview', game, e.message) : null,
  }));
}
