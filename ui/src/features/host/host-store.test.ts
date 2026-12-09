import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { HostStatus } from '@/bridge/types';
import { usePrefs } from '@/state/prefs';
import {
  isHosting,
  loadHostStatus,
  MY_SERVER_ID,
  playOnMyServer,
  portsProblem,
  receiveHostStatus,
  startHosting,
  useHost,
} from './host-store';

const { calls, connects } = vi.hoisted(() => ({ calls: [] as unknown[][], connects: [] as unknown[][] }));
vi.mock('@/bridge/client', () => ({
  errorMessage: (e: unknown) => (e instanceof Error ? e.message : String(e)),
  hostApi: vi.fn(async (method: string, ...args: unknown[]) => {
    calls.push([method, ...args]);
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
});
