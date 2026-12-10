import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { TournamentOptions, TournamentTypeView } from '@/bridge/types';
import { createTournament } from './createTournament';
import {
  cascade,
  checkTournament,
  DEFAULT_TOURNAMENT,
  loadTournamentProfile,
  packsFor,
  randomPool,
  toTournamentOptions,
  tournamentPlayers,
  tournamentRounds,
} from './tournamentSettings';

const calls: unknown[][] = [];
let replies: Record<string, unknown[]> = {};
vi.mock('@/bridge/client', () => ({
  session: vi.fn(async (method: string, ...args: unknown[]) => {
    calls.push([method, ...args]);
    return replies[method]?.length ? replies[method]!.shift() : null;
  }),
  bridgeApi: vi.fn(async (_method: string, path: string) => ({
    deck: { name: path, cards: [], sideboard: [] },
  })),
}));

const type = (t: Partial<TournamentTypeView>): TournamentTypeView => ({
  name: 'T',
  minPlayers: 2,
  maxPlayers: 16,
  numBoosters: 0,
  draft: false,
  limited: false,
  cubeBooster: false,
  elimination: true,
  random: false,
  reshuffled: false,
  richMan: false,
  jumpstart: false,
  ...t,
});
const BASE = {
  name: 'x',
  numberRounds: 0,
  matchOptions: { name: '', multiPlayer: false, quitRatio: 0, spectatorsAllowed: false },
} as unknown as TournamentOptions;
const extras = {
  seatTypes: [],
  banned: ['troll'],
  codes: [],
  gameType: 'Two Player Duel',
  deckType: 'Constructed - Modern',
  cubeDeck: null,
  jumpstartPacks: null,
};

describe('tournament settings', () => {
  it('starts drafts at 4 players and clamps to the type', () => {
    expect(tournamentPlayers(type({ draft: true, limited: true }), DEFAULT_TOURNAMENT)).toBe(4);
    expect(tournamentPlayers(type({}), DEFAULT_TOURNAMENT)).toBe(2);
    expect(tournamentPlayers(type({ maxPlayers: 8 }), { ...DEFAULT_TOURNAMENT, players: 12 })).toBe(8);
  });

  it('raises Swiss rounds to 3 past 4 players, and loads a bad construction time as 6', () => {
    expect(tournamentRounds(DEFAULT_TOURNAMENT, 4)).toBe(2);
    expect(tournamentRounds(DEFAULT_TOURNAMENT, 5)).toBe(3);
    expect(tournamentRounds({ ...DEFAULT_TOURNAMENT, rounds: 5 }, 8)).toBe(5);
    expect(loadTournamentProfile({ constructionMinutes: 45 }).constructionMinutes).toBe(6);
  });

  it('copies a change to every seat or booster below it', () => {
    expect(cascade(['A', 'B', 'C', 'D'], 1, 'X')).toEqual(['A', 'X', 'X', 'X']);
  });

  it('fills boosters from the saved sets the list still has, else the newest', () => {
    const sealed = type({ limited: true, numBoosters: 3 });
    expect(packsFor(sealed, { ...DEFAULT_TOURNAMENT, packsSealed: ['BLB', 'OLD'] }, ['FDN', 'BLB'])).toEqual([
      'BLB',
      'FDN',
      'FDN',
    ]);
  });

  it('cuts a random pool to 3 sets per player with a note, keeps a reshuffled one whole', () => {
    const sets = Array.from({ length: 10 }, (_, i) => `S${i}`);
    const random = randomPool(type({ random: true }), sets, 2, () => 0.5);
    expect(random.codes).toHaveLength(6);
    expect(random.note).toBe('More sets were selected than needed. 6 sets will be randomly chosen.');
    expect(randomPool(type({ reshuffled: true }), sets, 2).codes).toEqual(sets);
  });

  it('checks the pool, single-game size and cube deck with messages that say what to change', () => {
    const t = type({ draft: true, limited: true, random: true });
    expect(checkTournament(t, DEFAULT_TOURNAMENT, { codes: [], playerTypes: ['HUMAN'], cubeCards: 0 })).toBe(
      'Choose at least one set for the pool on the Boosters page.',
    );
    const seven = Array.from({ length: 7 }, () => 'COMPUTER_MAD' as const);
    expect(
      checkTournament(
        type({}),
        { ...DEFAULT_TOURNAMENT, singleGame: true },
        {
          codes: [],
          playerTypes: ['HUMAN', ...seven, 'COMPUTER_DRAFT_BOT'],
          cubeCards: 0,
        },
      ),
    ).toBe(
      'One game, everyone seats at most 6 people and computer players, and this tournament has 8. Remove seats on the Seats page, or turn off One game, everyone on the Matches page.',
    );
    expect(
      checkTournament(
        type({ draft: true, limited: true, cubeBooster: true }),
        {
          ...DEFAULT_TOURNAMENT,
          draftCube: 'Cube From Deck',
        },
        { codes: [], playerTypes: ['HUMAN'], cubeCards: 0 },
      ),
    ).toBe(
      'The cube from a deck has no cards. On the Cube page, choose Cube From Deck again and pick a deck file with cards in it.',
    );
    // a set draft with the cube setting left over from a cube draft
    expect(
      checkTournament(
        type({ draft: true, limited: true, cubeBooster: false }),
        { ...DEFAULT_TOURNAMENT, draftCube: 'Cube From Deck' },
        { codes: [], playerTypes: ['HUMAN'], cubeCards: 0 },
      ),
    ).toBeNull();
  });
});

describe('tournament options', () => {
  it('makes a draft: DraftOptions timing, limited matches, seconds of building time', () => {
    const t = type({
      name: 'Booster Draft Swiss',
      draft: true,
      limited: true,
      numBoosters: 3,
      elimination: false,
    });
    const o = toTournamentOptions(
      BASE,
      { ...DEFAULT_TOURNAMENT, draftTiming: 'REGULAR', constructionMinutes: 12 },
      {
        ...extras,
        type: t,
        seatTypes: ['COMPUTER_DRAFT_BOT', 'COMPUTER_DRAFT_BOT', 'HUMAN', 'HUMAN'],
        codes: ['BLB', 'BLB', 'DSK'],
      },
    );
    expect(o.tournamentType).toBe('Booster Draft Swiss');
    expect(o.playerTypes).toEqual(['HUMAN', 'COMPUTER_DRAFT_BOT', 'COMPUTER_DRAFT_BOT', 'HUMAN', 'HUMAN']);
    expect(o.numberRounds).toBe(3);
    expect((o.limitedOptions as unknown as { timing: string }).timing).toBe('REGULAR');
    expect(o.limitedOptions.sets).toEqual(['BLB', 'BLB', 'DSK']);
    expect(o.limitedOptions.constructionTime).toBe(720);
    expect(o.limitedOptions.draftCubeName).toBeNull();
    expect(o.matchOptions).toMatchObject({ deckType: 'Limited', gameType: 'Two Player Duel', limited: true });
  });

  it('makes a constructed one: the chosen formats, MULTIPLE/ALL, one win in single-game mode', () => {
    const o = toTournamentOptions(
      BASE,
      { ...DEFAULT_TOURNAMENT, singleGame: true, winsNeeded: 3 },
      {
        ...extras,
        type: type({ name: 'Constructed Elimination' }),
      },
    );
    expect(o.numberRounds).toBe(0);
    expect(o.limitedOptions).toMatchObject({ constructionTime: 0, numberBoosters: 0, draftCubeName: '' });
    expect('timing' in o.limitedOptions).toBe(false);
    expect(o.matchOptions).toMatchObject({
      deckType: 'Constructed - Modern',
      gameType: 'Two Player Duel',
      limited: false,
      winsNeeded: 1,
      attackOption: 'MULTIPLE',
      range: 'ALL',
      bannedUsers: ['troll'],
      // never set by the dialog: the engine's own values stay
      name: '',
      quitRatio: 0,
      spectatorsAllowed: false,
    });
  });
});

describe('createTournament', () => {
  beforeEach(() => {
    calls.length = 0;
    replies = {};
  });
  const req = () => ({
    roomId: 'room',
    username: 'me',
    options: { password: 'pw' } as TournamentOptions,
    seatTypes: ['COMPUTER_DRAFT_BOT', 'HUMAN', 'COMPUTER_MAD'] as (
      'COMPUTER_DRAFT_BOT' | 'HUMAN' | 'COMPUTER_MAD'
    )[],
    seatSkills: [4],
    deck: 'mine.dck',
  });

  it('seats the AIs with your deck, then you with the password', async () => {
    replies = { createTournamentTable: [{ tableId: 't' }], joinTournamentTable: [true, true, true] };
    expect(await createTournament(req())).toBe(true);
    const joins = calls.filter(([m]) => m === 'joinTournamentTable');
    expect(joins.map((c) => [c[3], c[4], c[5], (c[6] as { name: string }).name, c[7]])).toEqual([
      ['Computer 2', 'COMPUTER_DRAFT_BOT', 4, 'mine.dck', ''],
      ['Computer 4', 'COMPUTER_MAD', 2, 'mine.dck', ''],
      ['me', 'HUMAN', 1, 'mine.dck', 'pw'],
    ]);
  });

  it('stays quiet when the server refuses the table, removes it when a seat fails', async () => {
    replies = { createTournamentTable: [null] };
    expect(await createTournament(req())).toBe(false);
    expect(calls.map(([m]) => m)).toEqual(['createTournamentTable']);
    calls.length = 0;
    replies = { createTournamentTable: [{ tableId: 't' }], joinTournamentTable: [false] };
    expect(await createTournament(req())).toBe(false);
    expect(calls.at(-1)).toEqual(['removeTable', 'room', 't']);
  });
});
