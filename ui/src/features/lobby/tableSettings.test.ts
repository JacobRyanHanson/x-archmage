import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MatchOptions } from '@/bridge/types';
import { createTable } from './createTable';
import {
  checkTable,
  DEFAULT_TABLE,
  loadProfile,
  playersFor,
  seatDeck,
  seatType,
  toMatchOptions,
} from './tableSettings';

const calls: unknown[][] = [];
let replies: Record<string, unknown[]> = {};
vi.mock('@/bridge/client', () => ({
  session: vi.fn(async (method: string, ...args: unknown[]) => {
    calls.push([method, ...args]);
    const queue = replies[method];
    return queue?.length ? queue.shift() : null;
  }),
  bridgeApi: vi.fn(async (method: string, ...args: unknown[]) => {
    calls.push([method, ...args]);
    if (method === 'loadDeck')
      return { deck: { name: String(args[0]), cards: [], sideboard: [] }, errors: '' };
    return { gameType: args[1], name: args[0], playerTypes: [] };
  }),
}));

describe('table settings', () => {
  it('needs the matching game type for commander-like decks, both ways', () => {
    expect(checkTable('Variant Magic - Commander', 'Two Player Duel')).toBe(
      "Two Player Duel can't use Commander decks. Set Game type to Commander Two Player Duel or Commander Free For All, or choose another deck type.",
    );
    expect(checkTable('Variant Magic - Commander', 'Commander Free For All')).toBeNull();
    expect(checkTable('Constructed - Modern', 'Brawl Two Player Duel')).toBe(
      'Brawl Two Player Duel needs Brawl decks. Set Deck type to Brawl or Duel Brawl, or choose another game type.',
    );
    expect(checkTable('Variant Magic - Momir Basic', 'Two Player Duel')).toBe(
      "Two Player Duel can't use Momir Basic decks. Set Game type to a Momir Basic game type, or choose another deck type.",
    );
    expect(checkTable('Constructed - Modern', 'Two Player Duel')).toBeNull();
  });

  it('gives an AI seat the nearest earlier deck, then yours', () => {
    const s = { ...DEFAULT_TABLE, deck: 'mine.dck', seatDecks: [null, 'b.dck', null] };
    expect(seatDeck(s, 0)).toBe('mine.dck');
    expect(seatDeck(s, 1)).toBe('b.dck');
    expect(seatDeck(s, 2)).toBe('b.dck');
  });

  it('takes the saved seat type when the server still offers it, else its second', () => {
    const s = { ...DEFAULT_TABLE, seatTypes: ['COMPUTER_MAD' as const] };
    expect(seatType(s, 0, ['HUMAN', 'COMPUTER_MAD'])).toBe('COMPUTER_MAD');
    expect(seatType(s, 0, ['HUMAN', 'COMPUTER_MONTE_CARLO'])).toBe('COMPUTER_MONTE_CARLO');
    expect(seatType(s, 1, ['HUMAN'])).toBe('HUMAN');
  });

  it('clamps players to the game type and fills old profiles from the defaults', () => {
    const ffa = {
      name: 'FFA',
      minPlayers: 3,
      maxPlayers: 10,
      numTeams: 0,
      playersPerTeam: 0,
      useRange: true,
      useAttackOption: true,
    };
    expect(playersFor(ffa, 2)).toBe(3);
    expect(playersFor(ffa, 12)).toBe(10);
    expect(loadProfile({ name: 'Mine' })).toEqual({ ...DEFAULT_TABLE, name: 'Mine' });
  });

  it('maps settings over the engine defaults', () => {
    const base = { name: 'x', gameType: 'Two Player Duel', freeMulligans: 9 } as unknown as MatchOptions;
    const options = toMatchOptions(
      base,
      { ...DEFAULT_TABLE, deckType: 'Limited', password: 'pw' },
      {
        seatTypes: ['COMPUTER_MAD', 'HUMAN'],
        range: 'ALL',
        attack: 'MULTIPLE',
        banned: ['troll'],
      },
    );
    expect(options.playerTypes).toEqual(['HUMAN', 'COMPUTER_MAD', 'HUMAN']);
    expect(options.limited).toBe(true);
    expect(options.password).toBe('pw');
    expect(options.bannedUsers).toEqual(['troll']);
    expect(options.freeMulligans).toBe(0);
    expect(options.name).toBe('x');
  });
});

describe('createTable', () => {
  const request = () => ({
    roomId: 'room',
    username: 'me',
    settings: {
      ...DEFAULT_TABLE,
      players: 4,
      deck: 'mine.dck',
      seatDecks: [null, null, 'ai.dck'],
      seatSkills: [5],
      password: 'pw',
    },
    seatTypes: ['COMPUTER_MAD', 'HUMAN', 'COMPUTER_MONTE_CARLO'] as const,
    range: 'ALL' as const,
    attack: 'MULTIPLE' as const,
    banned: [],
  });
  beforeEach(() => {
    calls.length = 0;
    replies = {};
  });
  const sessionCalls = () =>
    calls.filter(([m]) => m === 'createTable' || m === 'joinTable' || m === 'removeTable');

  it('seats the AIs in order with their decks, skips open seats, then joins you with the password', async () => {
    replies = { createTable: [{ tableId: 't1' }], joinTable: [true, true, true] };
    expect(await createTable({ ...request(), seatTypes: [...request().seatTypes] })).toBe(true);
    const joins = sessionCalls().filter(([m]) => m === 'joinTable');
    expect(joins.map((c) => [c[3], c[4], c[5], (c[6] as { name: string }).name, c[7]])).toEqual([
      ['Computer 2', 'COMPUTER_MAD', 5, 'mine.dck', ''],
      ['Computer 4', 'COMPUTER_MONTE_CARLO', 2, 'ai.dck', ''],
      ['me', 'HUMAN', 1, 'mine.dck', 'pw'],
    ]);
  });

  it('removes the table when a seat cannot join', async () => {
    replies = { createTable: [{ tableId: 't1' }], joinTable: [true, false] };
    expect(await createTable({ ...request(), seatTypes: [...request().seatTypes] })).toBe(false);
    expect(sessionCalls().map(([m]) => m)).toEqual(['createTable', 'joinTable', 'joinTable', 'removeTable']);
  });

  it('removes the table when you cannot join', async () => {
    replies = { createTable: [{ tableId: 't1' }], joinTable: [true, true, false] };
    expect(await createTable({ ...request(), seatTypes: [...request().seatTypes] })).toBe(false);
    expect(sessionCalls().at(-1)).toEqual(['removeTable', 'room', 't1']);
  });

  it('stops when the server refuses the table', async () => {
    replies = { createTable: [null] };
    expect(await createTable({ ...request(), seatTypes: [...request().seatTypes] })).toBe(false);
    expect(sessionCalls().map(([m]) => m)).toEqual(['createTable']);
  });
});
