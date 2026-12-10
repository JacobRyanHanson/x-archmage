import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HostStatus } from '@/bridge/types';
import { useApp } from '@/state/app';
import { usePrefs } from '@/state/prefs';
import {
  ensureLocalServer,
  isHosting,
  isThisComputer,
  loadHostStatus,
  MY_SERVER_ID,
  playOnMyServer,
  portsProblem,
  receiveHostStatus,
  startHosting,
  useHost,
} from './host-store';

const { calls, connects, local } = vi.hoisted(() => ({
  calls: [] as unknown[][],
  connects: [] as unknown[][],
  /** whether something already listens on this computer's port (HostService.listening) */
  local: { listening: false },
}));
vi.mock('@/bridge/client', () => ({
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  hostApi: vi.fn(async (method: string, ...args: unknown[]) => {
    calls.push([method, ...args]);
    if (method === 'listening') return local.listening;
    if (method === 'start' && (args[0] as { port: number }).port === 1)
      throw new Error('Ports must be whole numbers');
    return status(method === 'status' ? 'idle' : 'starting');
  }),
  bridgeApi: vi.fn(async (method: string) => (method === 'getInfo' ? { version: 'x', appMode: true } : null)),
}));
vi.mock('@/state/session', () => ({
  connectToServer: vi.fn(async (...args: unknown[]) => {
    connects.push(args);
    return { ok: true };
  }),
}));

const step = { state: 'idle' as const, message: '' };
function status(phase: HostStatus['phase'], port = 17271): HostStatus {
  return {
    phase,
    message: '',
    server: step,
    router: step,
    firewall: step,
    lanAddresses: [],
    externalAddress: null,
    internetReady: false,
    port,
    secondaryPort: port + 8,
    advice: null,
    logFile: null,
  };
}

beforeEach(() => {
  calls.length = 0;
  local.listening = false;
  connects.length = 0;
  useHost.setState({
    status: null,
    panelOpen: true,
    error: null,
    port: 17271,
    secondaryPort: 17279,
    preview: false,
  });
  usePrefs.setState({ servers: [], lastServerId: '' });
});

describe('host store', () => {
  it('checks the ports before starting', () => {
    expect(portsProblem(17171, 17179)).toBeNull();
    expect(portsProblem(17171, 17171)).toMatch(/different/);
    expect(portsProblem(17171, 17172)).toMatch(/\+ 1/);
    expect(portsProblem(80, 17179)).toMatch(/1024/);
    expect(portsProblem(17171.5, 17179)).toMatch(/whole/);
  });

  it('starts with the chosen ports and shows what the bridge answered, or its refusal', async () => {
    await startHosting();
    expect(calls).toEqual([['start', { port: 17271, secondaryPort: 17279 }]]);
    expect(useHost.getState().status?.phase).toBe('starting');

    useHost.setState({ port: 1 });
    await startHosting();
    expect(useHost.getState().error).toMatch(/whole numbers/);
  });

  it('reads the status and app mode on connect, and takes events', async () => {
    await loadHostStatus();
    expect(useHost.getState().status?.phase).toBe('idle');
    expect(useHost.getState().appMode).toBe(true);
    receiveHostStatus(status('running'));
    expect(isHosting(useHost.getState().status)).toBe(true);
  });

  it('leaves a preview fixture alone', async () => {
    useHost.setState({ preview: true, status: status('failed') });
    receiveHostStatus(status('running'));
    await loadHostStatus();
    await startHosting();
    expect(useHost.getState().status?.phase).toBe('failed');
    expect(calls).toEqual([]);
  });

  it('play on my server adds or updates the entry and connects with the username', async () => {
    useHost.setState({ status: status('running', 17271) });
    await playOnMyServer('Lyra');
    expect(usePrefs.getState().servers).toEqual([
      { id: MY_SERVER_ID, name: 'My server', host: '127.0.0.1', port: 17271 },
    ]);
    expect(usePrefs.getState().lastServerId).toBe(MY_SERVER_ID);
    expect(connects).toEqual([[usePrefs.getState().servers[0], 'Lyra', '']]);
    expect(useHost.getState().panelOpen).toBe(false);

    useHost.setState({ status: status('running', 18000) });
    const result = await playOnMyServer('  ');
    expect(result).toEqual({ serverId: MY_SERVER_ID, error: null });
    expect(usePrefs.getState().servers.map((s) => s.port)).toEqual([18000]);
    expect(connects).toHaveLength(1); // no username: only chosen
  });

  it('play on my server uses the list entry for this computer, and leaves a connect on its way alone', async () => {
    const local = { id: 'local', name: 'Local server', host: 'localhost', port: 17171 };
    usePrefs.setState({ servers: [local] });
    useHost.setState({ status: status('running', 17171) });
    useApp.setState({ connection: 'connecting' });
    const result = await playOnMyServer('Lyra');
    expect(result).toEqual({ serverId: 'local', error: null });
    expect(usePrefs.getState().servers).toEqual([local]);
    expect(usePrefs.getState().lastServerId).toBe('local');
    expect(connects).toEqual([]);
    useApp.setState({ connection: 'offline' });
    await playOnMyServer('Lyra');
    expect(connects).toEqual([[local, 'Lyra', '']]);
  });

  it('connecting to this computer: uses the server already there, else hosts on that port and waits for it', async () => {
    expect(isThisComputer('localhost')).toBe(true);
    expect(isThisComputer(' 127.0.0.1 ')).toBe(true);
    expect(isThisComputer('beta.xmage.today')).toBe(false);

    // another program already listens there: nothing to start
    local.listening = true;
    expect(await ensureLocalServer(17171)).toBeNull();
    expect(calls).toEqual([['listening', 17171]]);

    // nothing there: hosting starts on that port (the other port moves out of the way) and Connect waits
    local.listening = false;
    calls.length = 0;
    useHost.setState({ panelOpen: false });
    const waiting = ensureLocalServer(17171);
    await vi.waitFor(() => expect(calls.at(-1)?.[0]).toBe('start'));
    expect(calls).toEqual([
      ['listening', 17171],
      ['start', { port: 17171, secondaryPort: 17279 }],
    ]);
    expect(useHost.getState().panelOpen).toBe(true);
    receiveHostStatus(status('preparingCards', 17171));
    receiveHostStatus(status('running', 17171));
    expect(await waiting).toBeNull();

    // running there already: straight through
    calls.length = 0;
    expect(await ensureLocalServer(17171)).toBeNull();
    expect(calls).toEqual([]);
  });

  it('says why when the server on this computer does not start', async () => {
    const waiting = ensureLocalServer(17171);
    await vi.waitFor(() => expect(calls.at(-1)?.[0]).toBe('start'));
    receiveHostStatus({
      ...status('failed', 17171),
      server: { state: 'error', message: 'Port 17179 is in use.' },
    });
    expect(await waiting).toBe('Port 17179 is in use.');

    useHost.setState({ status: status('running', 17271) });
    expect(await ensureLocalServer(17171)).toMatch(/hosting on port 17271/);
  });
});
