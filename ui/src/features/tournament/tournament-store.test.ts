import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TournamentPlayerView, TournamentView } from '@/bridge/types';
import { useApp } from '@/state/app';
import { useChats } from '@/state/chats';
import {
  canQuit,
  canWatch,
  closeTournament,
  dropTournaments,
  hms,
  runOnDuration,
  showTournament,
  stateText,
  tournamentOfTable,
  useTournaments,
  watchTournament,
} from './tournament-store';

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
}));

const view = (patch: Partial<TournamentView> = {}): TournamentView => ({
  tournamentName: 'Draft',
  tournamentType: 'Booster Draft Elimination',
  tournamentState: 'Dueling',
  startTime: 'Dec 8, 2026, 1:00:00 PM',
  endTime: '',
  stepStartTime: 'Dec 8, 2026, 1:00:00 PM',
  serverTime: 'Dec 8, 2026, 1:12:05 PM',
  constructionTime: 600,
  watchingAllowed: true,
  rounds: [],
  players: [],
  runningInfo: '',
  ...patch,
});
const player = (name: string, quit = false) => ({ name, quit }) as TournamentPlayerView;
const methods = () => calls.map((c) => c[0]);

beforeEach(() => {
  vi.useFakeTimers();
  calls.length = 0;
  handlers = { getTournamentChatId: () => 'chat-t', joinTournament: () => true };
  useTournaments.setState({ open: {} });
  useApp.setState({ route: { screen: 'tournament', tournamentId: 'T1', tableId: 'tbl' } });
});
afterEach(() => {
  vi.useRealTimers();
  dropTournaments();
});

describe('display', () => {
  it('formats durations as h:mm:ss', () => {
    expect(hms(0)).toBe('0:00:00');
    expect(hms(65)).toBe('0:01:05');
    expect(hms(3 * 3600 + 7)).toBe('3:00:07');
    expect(hms(-4)).toBe('0:00:00');
  });

  it('counts dueling and drafting up and construction down, by the server clock', () => {
    expect(stateText(view())).toBe('Dueling (0:12:05)');
    expect(stateText(view({ tournamentState: 'Drafting', runningInfo: 'booster/card: 2/5' }))).toBe(
      'Drafting (0:12:05), booster/card: 2/5',
    );
    expect(stateText(view({ tournamentState: 'Constructing' }))).toBe('Constructing (0:00:00)');
    expect(stateText(view({ tournamentState: 'Constructing', constructionTime: 900 }))).toBe(
      'Constructing (0:02:55)',
    );
    // the clock runs on between polls
    expect(stateText(view(), 3000)).toBe('Dueling (0:12:08)');
  });

  it('leaves other states raw and the clock empty without a step start', () => {
    expect(stateText(view({ tournamentState: 'Finished' }))).toBe('Finished');
    expect(stateText(view({ stepStartTime: '' }))).toBe('Dueling ()');
    expect(stateText(view({ tournamentState: 'Finished', runningInfo: 'running single game match' }))).toBe(
      'Finished, running single game match',
    );
  });

  it('offers Quit only to a player still in a running tournament', () => {
    const players = [player('me'), player('gone', true)];
    expect(canQuit(view({ players }), 'me')).toBe(true);
    expect(canQuit(view({ players }), 'gone')).toBe(false);
    expect(canQuit(view({ players }), 'watcher')).toBe(false);
    expect(canQuit(view({ players, endTime: 'Dec 8, 2026, 2:00:00 PM' }), 'me')).toBe(false);
    expect(canQuit(null, 'me')).toBe(false);
  });

  it('offers Watch for running games when watching is allowed', () => {
    expect(canWatch(view(), 'Dueling (0:01:00)')).toBe(true);
    expect(canWatch(view(), 'Finished (0:20:00)')).toBe(false);
    expect(canWatch(view({ watchingAllowed: false }), 'Dueling (0:01:00)')).toBe(false);
  });
});

describe('panel', () => {
  it('opens: chat id, join the tournament, then the chat', async () => {
    await showTournament('tbl', 'T1');
    expect(methods()).toEqual(['getTournamentChatId', 'joinTournament', 'joinChat']);
    expect(calls[2]).toEqual(['joinChat', 'chat-t']);
    expect(useTournaments.getState().open.T1).toMatchObject({ tableId: 'tbl', chatId: 'chat-t', view: null });
    expect(tournamentOfTable('tbl')?.tournamentId).toBe('T1');
    expect(tournamentOfTable('other')).toBeNull();
  });

  it('reuses an open panel', async () => {
    await showTournament('tbl', 'T1');
    calls.length = 0;
    await showTournament('tbl', 'T1');
    expect(calls).toEqual([]);
  });

  it('closes itself when the join is refused or there is no chat', async () => {
    handlers.joinTournament = () => false;
    await showTournament('tbl', 'T1');
    expect(useTournaments.getState().open.T1).toBeUndefined();
    expect(methods()).not.toContain('joinChat');
    expect(useApp.getState().route).toEqual({ screen: 'lobby' });
  });

  it('takes the pushed views while watched, from when they arrive, and keeps the last on a null', async () => {
    await showTournament('tbl', 'T1');
    const stop = watchTournament('T1');
    expect(watched.get('tournament:T1')).toBe(1);
    vi.setSystemTime(10_000);
    feeds.get('tournament:T1')?.(view());
    expect(useTournaments.getState().open.T1).toMatchObject({ receivedAt: 10_000 });
    expect(useTournaments.getState().open.T1?.view?.tournamentState).toBe('Dueling');
    feeds.get('tournament:T1')?.(null);
    expect(useTournaments.getState().open.T1?.view?.tournamentState).toBe('Dueling');
    stop();
    expect(watched.get('tournament:T1')).toBe(0);
    expect(feeds.has('tournament:T1')).toBe(false);
    expect(methods()).not.toContain('getTournament');
  });

  it('Close leaves the chat, not the tournament, and returns to the lobby', async () => {
    await showTournament('tbl', 'T1');
    closeTournament('T1');
    expect(calls.at(-1)).toEqual(['leaveChat', 'chat-t']);
    expect(methods()).not.toContain('quitTournament');
    expect(useTournaments.getState().open.T1).toBeUndefined();
    expect(useChats.getState().messages['chat-t']).toBeUndefined();
    expect(useApp.getState().route).toEqual({ screen: 'lobby' });
  });
});

describe('runOnDuration', () => {
  it("runs a playing game's duration on and leaves other states alone", () => {
    expect(runOnDuration('Dueling (0:12:05)', 60_000)).toBe('Dueling (0:13:05)');
    expect(runOnDuration('Dueling (0:59:59)', 1_500)).toBe('Dueling (1:00:00)');
    expect(runOnDuration('Finished (0:12:05)', 60_000)).toBe('Finished (0:12:05)');
    expect(runOnDuration('Dueling', 60_000)).toBe('Dueling');
  });
});
