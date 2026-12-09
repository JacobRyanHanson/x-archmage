import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SeatView, TableView } from '@/bridge/types';
import { useApp } from '@/state/app';
import { isLimitedTournament } from './join';
import { createTestGame, TEST_GAMES } from './testGame';
import {
  closeWaiting,
  leaveWaiting,
  openWaiting,
  startWaiting,
  swapSeats,
  useWaiting,
} from './waiting-store';

const calls: unknown[][] = [];
let handlers: Record<string, (...args: unknown[]) => unknown> = {};
const { feeds, watched } = vi.hoisted(() => ({
  feeds: new Map<string, (data: unknown) => void>(),
  watched: new Map<string, number>(),
}));
vi.mock('@/bridge/client', () => ({
  bridge: {
    watch: (topic: string) => {
      watched.set(topic, (watched.get(topic) ?? 0) + 1);
      return () => watched.set(topic, (watched.get(topic) ?? 1) - 1);
    },
    onFeed: (topic: string, handler: (data: unknown) => void) => {
      feeds.set(topic, handler);
      return () => feeds.delete(topic);
    },
  },
  session: vi.fn(async (method: string, ...args: unknown[]) => {
    calls.push([method, ...args]);
    return handlers[method]?.(...args) ?? null;
  }),
  bridgeApi: vi.fn(async (method: string, ...args: unknown[]) => {
    calls.push([method, ...args]);
    if (method === 'loadDeck') throw new Error('no such deck');
    return { name: args[0], gameType: args[1], playerTypes: [] };
  }),
  cards: vi.fn(async (method: string, ...args: unknown[]) => {
    calls.push([method, ...args]);
    return { deck: { name: 'basics', cards: [{ cardName: 'Swamp', amount: 5 }], sideboard: [] }, errors: '' };
  }),
}));

const seat = (name: string | null, type: SeatView['playerType'] = 'HUMAN') =>
  ({ playerId: name, playerName: name ?? '', playerType: type }) as unknown as SeatView;
const table = (state: TableView['tableState'], seats: SeatView[]) =>
  ({ tableId: 't1', tableState: state, seats }) as unknown as TableView;

/** the bridge pushes the table (Feeds: table:<room>:<table>) */
const push = (data: TableView | null) => feeds.get('table:room:t1')?.(data);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  calls.length = 0;
  handlers = { getTableChatId: () => 'chat1', isTableOwner: () => true };
  useApp.setState({ notices: [] });
});
afterEach(() => {
  closeWaiting('t1');
  vi.useRealTimers();
});

describe('waiting for players', () => {
  it('opens only with a table chat, joins it and watches the table', async () => {
    handlers.getTableChatId = () => null;
    await openWaiting('room', 't1', false);
    expect(useWaiting.getState().tables).toEqual([]);
    expect(watched.get('table:room:t1') ?? 0).toBe(0);

    handlers.getTableChatId = () => 'chat1';
    await openWaiting('room', 't1', false);
    expect(calls.map(([m]) => m)).toContain('joinChat');
    expect(watched.get('table:room:t1')).toBe(1);
    expect(useWaiting.getState().tables[0]).toMatchObject({ chatId: 'chat1', isOwner: true, table: null });
    push(table('WAITING', [seat('me'), seat(null)]));
    expect(useWaiting.getState().tables[0]?.table?.tableState).toBe('WAITING');
  });

  it('closes itself (leaving the chat, not the table) once the table starts or is gone', async () => {
    await openWaiting('room', 't1', false);
    push(table('WAITING', [seat('me'), seat(null)]));
    push(table('DUELING', [seat('me'), seat('you')]));
    expect(useWaiting.getState().tables).toEqual([]);
    expect(calls.map(([m]) => m)).toContain('leaveChat');
    expect(calls.map(([m]) => m)).not.toContain('leaveTable');
    expect(watched.get('table:room:t1')).toBe(0);

    await openWaiting('room', 't1', false);
    push(null);
    expect(useWaiting.getState().tables).toEqual([]);
  });

  it('tells you when people join and leave, counting seated humans only', async () => {
    const seats = [seat('me'), seat('ai', 'COMPUTER_MAD'), seat(null), seat(null)];
    await openWaiting('room', 't1', false);
    push(table('WAITING', [...seats]));
    seats[2] = seat('lyra');
    push(table('WAITING', [...seats]));
    seats[2] = seat(null);
    push(table('WAITING', [...seats]));
    expect(useApp.getState().notices.map((n) => n.title)).toEqual([
      'New player joined your game.',
      'A player left your game.',
    ]);
  });

  it('says the game can start when every seat has a person', async () => {
    await openWaiting('room', 't1', false);
    push(table('WAITING', [seat('me'), seat(null)]));
    push(table('WAITING', [seat('me'), seat('lyra')]));
    expect(useApp.getState().notices.map((n) => n.title)).toEqual(['The game can start.']);
  });

  it('stays open when the server refuses the leave, closes when it agrees or fails', async () => {
    await openWaiting('room', 't1', false);
    handlers.leaveTable = () => false;
    await leaveWaiting('t1');
    expect(useWaiting.getState().tables).toHaveLength(1);
    handlers.leaveTable = () => {
      throw new Error('gone');
    };
    await leaveWaiting('t1');
    expect(useWaiting.getState().tables).toHaveLength(0);
  });

  it('starts a tournament table with startTournament and closes on success', async () => {
    handlers.startTournament = () => true;
    await openWaiting('room', 't1', true);
    await startWaiting('t1');
    expect(calls.some(([m]) => m === 'startTournament')).toBe(true);
    expect(useWaiting.getState().tables).toHaveLength(0);
  });

  it('swaps seats only inside the table', async () => {
    await openWaiting('room', 't1', false);
    push(table('READY_TO_START', [seat('me'), seat('you')]));
    expect(await swapSeats('t1', 0, -1)).toBe(false);
    expect(await swapSeats('t1', 0, 1)).toBe(true);
    expect(calls.filter(([m]) => m === 'swapSeats')).toEqual([['swapSeats', 'room', 't1', 0, 1]]);
  });
});

describe('quick start and joining', () => {
  it('builds a 4-player test game on the basics deck and starts it', async () => {
    handlers.createTable = () => ({ tableId: 'tt' });
    await createTestGame('room', TEST_GAMES[1]);
    const options = calls.find(([m]) => m === 'createTable')?.[2] as Record<string, unknown>;
    expect(options.playerTypes).toEqual(['HUMAN', 'COMPUTER_MAD', 'COMPUTER_MAD', 'COMPUTER_MAD']);
    expect(options.deckType).toBe('Variant Magic - Freeform Commander');
    expect(options.range).toBe('ONE');
    const joins = calls.filter(([m]) => m === 'joinTable').map((c) => c[3]);
    expect(joins).toEqual(['Human', 'Computer 2', 'Computer 3', 'Computer 4']);
    expect(calls.at(-1)?.[0]).toBe('startMatch');
  });

  it('names the lone AI of a duel plain "Computer"', async () => {
    handlers.createTable = () => ({ tableId: 'tt' });
    await createTestGame('room', TEST_GAMES[2]);
    expect(calls.filter(([m]) => m === 'joinTable').map((c) => [c[3], c[4]])).toEqual([
      ['Human', 'HUMAN'],
      ['Computer', 'COMPUTER_MONTE_CARLO'],
    ]);
  });

  it('treats every non-constructed tournament as limited', () => {
    const t = (isTournament: boolean, gameType: string) => ({ isTournament, gameType }) as TableView;
    expect(isLimitedTournament(t(true, 'Booster Draft Elimination'))).toBe(true);
    expect(isLimitedTournament(t(true, 'Constructed Elimination'))).toBe(false);
    expect(isLimitedTournament(t(false, 'Two Player Duel'))).toBe(false);
  });
});
