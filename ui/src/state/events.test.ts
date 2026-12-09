import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientEvent } from '@/bridge/types';

let listener: ((event: ClientEvent) => void) | null = null;
const { bridgeApi, deliverFeed, session } = vi.hoisted(() => ({
  bridgeApi: vi.fn((..._args: unknown[]): Promise<unknown> =>
    Promise.resolve({ version: 'test', cardDatabaseReady: true }),
  ),
  deliverFeed: vi.fn(),
  session: vi.fn((..._args: unknown[]): Promise<unknown> => Promise.resolve(null)),
}));
vi.mock('@/bridge/client', () => ({
  bridge: {
    on: (l: (event: ClientEvent) => void) => {
      listener = l;
      return () => undefined;
    },
    onState: () => () => undefined,
    connect: () => undefined,
    deliverFeed,
  },
  bridgeApi,
  session,
}));

const { startEventRouting } = await import('./events');
const { useApp } = await import('./app');

const callback = (method: string, data: unknown) =>
  ({ type: 'callback', payload: { method, messageId: 1, objectId: null, data } }) as unknown as ClientEvent;

describe('callback handling (CallbackClientImpl)', () => {
  beforeEach(() => {
    useApp.setState({ messageDialogs: [] });
    startEventRouting();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('shows SHOW_USERMESSAGE only with a title and a message', () => {
    listener!(callback('SHOW_USERMESSAGE', ['Join Table', 'Table is full']));
    listener!(callback('SHOW_USERMESSAGE', ['only one']));
    expect(useApp.getState().messageDialogs.map((m) => [m.title, m.message])).toEqual([
      ['Join Table', 'Table is full'],
    ]);
  });

  it('reports a failing handler as "General error" and keeps handling later callbacks', () => {
    // a SHOW_USERMESSAGE without a list makes the handler throw
    listener!(callback('SHOW_USERMESSAGE', null));
    listener!(callback('SERVER_MESSAGE', { message: 'Restart in 5 minutes' }));
    const shown = useApp.getState().messageDialogs;
    expect(shown[0]?.title).toBe('General error');
    expect(shown[1]).toMatchObject({ title: 'Server message', message: 'Restart in 5 minutes' });
  });
});

describe('bridge events', () => {
  beforeEach(() => {
    startEventRouting();
  });

  it('hands feed data to the feed handlers', () => {
    listener!({ type: 'feed', payload: { topic: 'tables:r', data: [1] } });
    expect(deliverFeed).toHaveBeenCalledWith('tables:r', [1]);
  });

  it('takes the card database ready event', () => {
    useApp.setState({ cardDatabaseReady: false });
    listener!({ type: 'cardDatabaseReady', payload: null });
    expect(useApp.getState().cardDatabaseReady).toBe(true);
  });

  it('after joining a started game, has the bridge resend its first data and then asks the server', async () => {
    const calls: unknown[][] = [];
    session.mockImplementation((...args: unknown[]) => {
      calls.push(args);
      return Promise.resolve(args[0] === 'joinGame' ? true : null);
    });
    bridgeApi.mockImplementation((...args: unknown[]) => {
      calls.push(args);
      return Promise.resolve(true);
    });
    vi.stubGlobal('crypto', { randomUUID: () => 'random' });
    listener!({
      type: 'callback',
      payload: {
        method: 'START_GAME',
        messageId: 7,
        objectId: 'g1',
        data: { gameId: 'g1', playerId: 'p1', currentTableId: 't1', parentTableId: null },
      },
    } as unknown as ClientEvent);
    await vi.waitFor(() => expect(calls.at(-1)?.[0]).toBe('sendPlayerUUID'));
    expect(calls.map((c) => c[0])).toEqual([
      'getGameChatId',
      'joinGame',
      'resendFirstGameData',
      'sendPlayerUUID',
    ]);
    expect(calls.at(-1)).toEqual(['sendPlayerUUID', 'g1', 'random']);
    vi.unstubAllGlobals();
  });
});
