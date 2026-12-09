/**
 * Hosting a server on this computer: the bridge's HostService status (its `hostStatus` events, and `status()` on each
 * connect), whether the host panel is open, and the ports the user chose (kept on this computer).
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { bridgeApi, errorMessage, hostApi } from '@/bridge/client';
import type { HostOptions, HostStatus } from '@/bridge/types';
import { connectToServer } from '@/state/session';
import { usePrefs, type ServerEntry } from '@/state/prefs';

export const DEFAULT_HOST_PORT = 17171;
export const DEFAULT_HOST_SECONDARY_PORT = 17179;
/** the server list's entry for the server this computer hosts */
export const MY_SERVER_ID = 'my-server';

interface HostState {
  /** the bridge's last word; null until it answered */
  status: HostStatus | null;
  panelOpen: boolean;
  /** a start or stop the bridge refused (it answers at once; the work goes on in the bridge) */
  error: string | null;
  port: number;
  secondaryPort: number;
  /** the bridge runs as the double-clicked app (getInfo().appMode): it offers Quit */
  appMode: boolean;
  /** Quit was chosen: the bridge is gone for good */
  quit: boolean;
  /** a preview shows fixture data: the bridge's events leave it alone */
  preview: boolean;
}

export const useHost = create<HostState>()(
  persist(
    (): HostState => ({
      status: null,
      panelOpen: false,
      error: null,
      port: DEFAULT_HOST_PORT,
      secondaryPort: DEFAULT_HOST_SECONDARY_PORT,
      appMode: false,
      quit: false,
      preview: false,
    }),
    {
      name: 'archmage.host',
      version: 1,
      partialize: (s) => ({ port: s.port, secondaryPort: s.secondaryPort }),
    },
  ),
);

/** a `hostStatus` event */
export function receiveHostStatus(status: HostStatus): void {
  if (useHost.getState().preview) return;
  useHost.setState({ status });
}

/** on each connect to the bridge: hosting's state and whether the bridge is the app (getInfo().appMode) */
export async function loadHostStatus(): Promise<void> {
  if (useHost.getState().preview) return;
  const [status, info] = await Promise.all([
    hostApi<HostStatus>('status').catch(() => null),
    bridgeApi<{ appMode?: boolean }>('getInfo').catch(() => null),
  ]);
  if (useHost.getState().preview) return;
  useHost.setState((s) => ({ status: status ?? s.status, appMode: info?.appMode === true }));
}

export const openHostPanel = () => useHost.setState({ panelOpen: true, error: null });
export const closeHostPanel = () => useHost.setState({ panelOpen: false });

/** a valid port pair: both in range and different */
export function portsProblem(port: number, secondaryPort: number): string | null {
  const ok = (p: number) => Number.isInteger(p) && p >= 1024 && p <= 65535;
  if (!ok(port) || !ok(secondaryPort)) return 'Ports must be whole numbers from 1024 to 65535.';
  if (port === secondaryPort) return 'The two ports must be different.';
  return null;
}

export async function startHosting(): Promise<void> {
  const { port, secondaryPort, preview } = useHost.getState();
  if (preview) return;
  useHost.setState({ error: null });
  try {
    const options: HostOptions = { port, secondaryPort };
    receiveHostStatus(await hostApi<HostStatus>('start', options));
  } catch (e) {
    useHost.setState({ error: errorMessage(e) });
  }
}

export async function stopHosting(): Promise<void> {
  if (useHost.getState().preview) return;
  useHost.setState({ error: null });
  try {
    receiveHostStatus(await hostApi<HostStatus>('stop'));
  } catch (e) {
    useHost.setState({ error: errorMessage(e) });
  }
}

/** the server list entry for this computer's server (127.0.0.1 at the hosted port) */
export function myServerEntry(port: number): ServerEntry {
  return { id: MY_SERVER_ID, name: 'My server', host: '127.0.0.1', port };
}

/**
 * "Play on my server": adds or updates "My server" in the server list and chooses it; with a username, connects
 * too. Returns the entry's id, and the connect's error when it failed.
 */
export async function playOnMyServer(username: string): Promise<{ serverId: string; error: string | null }> {
  const status = useHost.getState().status;
  const entry = myServerEntry(status?.port ?? useHost.getState().port);
  const prefs = usePrefs.getState();
  prefs.upsertServer(entry);
  prefs.patch({ lastServerId: entry.id });
  const name = username.trim();
  if (!name || useHost.getState().preview) return { serverId: entry.id, error: null };
  prefs.patch({ username: name });
  const result = await connectToServer(entry, name, '');
  if (result.ok) closeHostPanel();
  return { serverId: entry.id, error: result.ok ? null : result.error };
}

/** "Quit Archmage" (app mode): the bridge stops, hosting with it */
export async function quitApp(): Promise<void> {
  if (useHost.getState().preview) return;
  useHost.setState({ quit: true });
  await bridgeApi('quit').catch(() => undefined);
}

/** hosting is on its way up or running: the server process is there */
export const isHosting = (status: HostStatus | null): boolean =>
  !!status && ['starting', 'preparingCards', 'running'].includes(status.phase);
