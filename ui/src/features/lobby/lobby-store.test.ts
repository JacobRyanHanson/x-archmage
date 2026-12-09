import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { calls, feedCalls, handlers, session } = vi.hoisted(() => {
  const calls: string[] = [];
  return {
    calls,
    /** watch / unwatch / refresh calls to the bridge's feeds */
    feedCalls: [] as string[],
    handlers: new Map<string, (data: unknown) => void>(),
    session: vi.fn(async (method: string, ..._args: unknown[]): Promise<unknown> => {
      calls.push(method);
      if (method === 'getRoomChatId') return 'chat-1';
      return true;
    }),
  };
});
vi.mock('@/bridge/client', () => ({
  session,
  sessionOrNull: async (method: string, ...args: unknown[]) => {
    try {
      return await session(method, ...args);
    } catch {
      return null;
    }
  },
  bridge: {
    watch: (topic: string) => {
      feedCalls.push(`watch ${topic}`);
      return () => feedCalls.push(`unwatch ${topic}`);
    },
    refresh: (topic: string) => feedCalls.push(`refresh ${topic}`),
    onFeed: (topic: string, handler: (data: unknown) => void) => {
      handlers.set(topic, handler);
      return () => handlers.delete(topic);
    },
  },
}));

const { hideLobby, showFinishedMatches, showLobby, useLobby } = await import('./lobby-store');
const count = (method: string) => calls.filter((c) => c === method).length;
const settle = () => vi.advanceTimersByTimeAsync(0);
const push = (topic: string, data: unknown) => handlers.get(topic)?.(data);

describe('lobby data', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    calls.length = 0;
    feedCalls.length = 0;
  });
  afterEach(() => {
    hideLobby();
    vi.useRealTimers();
  });

  it('joins the chat once, then watches tables and users (finished only when selected)', async () => {
    const stop = showLobby('room', false);
    await settle();
    expect(count('joinChat')).toBe(1);
    expect(feedCalls).toEqual(['watch tables:room', 'watch users:room']);
    expect(useLobby.getState().loaded).toBe(false);
    push('tables:room', [{ tableId: 't1' }]);
    push('users:room', [{ usersView: [] }]);
    push('serverMessages:room', ['hello', '']);
    expect(useLobby.getState()).toMatchObject({
      loaded: true,
      tables: [{ tableId: 't1' }],
      users: { usersView: [] },
      serverMessages: ['hello'],
    });
    stop();
    expect(feedCalls.slice(2)).toEqual(['unwatch tables:room', 'unwatch users:room']);
  });

  it('keeps the object of every table that did not change', async () => {
    showLobby('room', false);
    await settle();
    push('tables:room', [
      { tableId: 't1', tableName: 'a' },
      { tableId: 't2', tableName: 'b' },
    ]);
    const [first, second] = useLobby.getState().tables;
    push('tables:room', [
      { tableId: 't1', tableName: 'a' },
      { tableId: 't2', tableName: 'changed' },
    ]);
    const [again, changed] = useLobby.getState().tables;
    expect(again).toBe(first);
    expect(changed).not.toBe(second);
  });

  it('stops watching off screen but keeps the chat; leaves it only on disconnect', async () => {
    const stop = showLobby('room', false);
    await settle();
    stop();
    expect(feedCalls.filter((c) => c.startsWith('unwatch'))).toHaveLength(2);
    expect(count('leaveChat')).toBe(0);
    showLobby('room', false);
    await settle();
    expect(count('joinChat')).toBe(1);
    expect(feedCalls.filter((c) => c === 'watch tables:room')).toHaveLength(2);
    hideLobby();
    expect(count('leaveChat')).toBe(1);
    expect(useLobby.getState().chatId).toBeNull();
  });

  it('the Finished toggle refreshes everything at once and watches the finished matches', async () => {
    showLobby('room', false);
    await settle();
    feedCalls.length = 0;
    showFinishedMatches(true);
    expect(feedCalls).toEqual(['watch finished:room', 'refresh tables:room', 'refresh users:room']);
    push('finished:room', [{ matchId: 'm' }]);
    expect(useLobby.getState().finished).toEqual([{ matchId: 'm' }]);
    feedCalls.length = 0;
    showFinishedMatches(false);
    expect(feedCalls).toEqual(['unwatch finished:room', 'refresh tables:room', 'refresh users:room']);
    expect(useLobby.getState().finished).toEqual([]);
  });

  it('watches nothing without a lobby chat', async () => {
    session.mockImplementationOnce(async () => {
      throw new Error('test mode unknown');
    });
    session.mockImplementationOnce(async () => null);
    showLobby('room2', false);
    await settle();
    expect(feedCalls).toEqual([]);
    showFinishedMatches(true);
    expect(feedCalls).toEqual([]);
  });
});
