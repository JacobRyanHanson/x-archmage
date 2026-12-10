/**
 * Hosting a server on this computer: the bridge's HostService status (its `hostStatus` events, and `status()` on each
 * connect), whether the host panel is open, and the ports the user chose (kept on this computer).
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { bridgeApi, errorMessage, hostApi } from '@/bridge/client';
import type { HostOptions, HostStatus } from '@/bridge/types';
import { useApp } from '@/state/app';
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
/** the port of the hosted server you stopped yourself (Stop, on this page or another), until hosting starts again */
let stoppedPort: number | null = null;

export function receiveHostStatus(status: HostStatus): void {
  if (useHost.getState().preview) return;
  // every open page hears it: hosting stopped by someone here (only Stop leads to "stopping"; a crash is "failed")
  const before = useHost.getState().status;
  if (status.phase === 'stopping') stoppedPort = status.port ?? before?.port ?? stoppedPort;
  if (status.phase === 'starting') stoppedPort = null;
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
  // the first port + 1 shares players' pictures (bridge PictureHost)
  if (secondaryPort === port + 1 || port + 1 > 65535)
    return "The second port can't be the first port + 1: Archmage shares players' pictures there.";
  return null;
}

export async function startHosting(): Promise<void> {
  const { port, secondaryPort, preview } = useHost.getState();
  if (preview) return;
  useHost.setState({ error: null });
  stoppedPort = null;
  try {
    const options: HostOptions = { port, secondaryPort };
    receiveHostStatus(await hostApi<HostStatus>('start', options));
  } catch (e) {
    useHost.setState({ error: errorMessage(e) });
  }
}

/**
 * A lost connection to `server` is one you caused by stopping the hosted server it was on (this computer, the port you
 * stopped): nothing to offer a reconnect for.
 */
export const stoppedByYou = (server: ServerEntry | null): boolean =>
  !!server && stoppedPort != null && isThisComputer(server.host) && server.port === stoppedPort;

export async function stopHosting(): Promise<void> {
  if (useHost.getState().preview) return;
  stoppedPort = useHost.getState().status?.port ?? useHost.getState().port;
  useHost.setState({ error: null });
  try {
    receiveHostStatus(await hostApi<HostStatus>('stop'));
  } catch (e) {
    useHost.setState({ error: errorMessage(e) });
  }
}

/** this computer's hosted server runs (or is starting) on `port` */
export const hostsOn = (port: number): boolean => {
  const status = useHost.getState().status;
  return isHosting(status) && status?.port === port;
};

/** a server list entry's host that is this computer */
export const isThisComputer = (host: string): boolean =>
  ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host.trim().toLowerCase());

/** the second port to host with beside `port`: the chosen one, unless it no longer fits (then `port` + 8) */
function secondaryFor(port: number): number {
  const chosen = useHost.getState().secondaryPort;
  return portsProblem(port, chosen) ? port + 8 : chosen;
}

/** what Connect does on this computer: go in now, or not (with what went wrong, or none: the host panel takes over) */
export type LocalServer = { go: true } | { go: false; problem: string | null };

/**
 * Connecting to a server on this computer (`port`). When this computer's hosted server runs there, or another program
 * already listens there, Connect goes in. Otherwise hosting starts on that port (or is starting there already): the
 * host panel opens and shows its steps, and "Play on my server" takes you in once it runs, when you choose.
 */
export async function ensureLocalServer(port: number): Promise<LocalServer> {
  if (useHost.getState().preview) return { go: true };
  const hosted = useHost.getState().status;
  if (hosted?.phase === 'running' && hosted.port === port) return { go: true };
  const starting = isHosting(hosted) && hosted?.port === port;
  if (!starting) {
    if (await hostApi<boolean>('listening', port).catch(() => false)) return { go: true };
    if (isHosting(hosted))
      return {
        go: false,
        problem: `You're hosting on port ${hosted!.port}, and nothing runs on port ${port}. Connect to port ${hosted!.port}, or stop hosting first.`,
      };
    const secondaryPort = secondaryFor(port);
    const problem = portsProblem(port, secondaryPort);
    if (problem) return { go: false, problem };
    useHost.setState({ port, secondaryPort });
    await startHosting();
    const refused = useHost.getState().error;
    if (refused) return { go: false, problem: refused };
  }
  openHostPanel();
  return { go: false, problem: null };
}

/** the server list entry for this computer's server (127.0.0.1 at the hosted port) */
export function myServerEntry(port: number): ServerEntry {
  return { id: MY_SERVER_ID, name: 'My server', host: '127.0.0.1', port };
}

/**
 * "Play on my server": chooses the server list's entry for this computer at the hosted port (Local server, say), or
 * adds "My server" when there is none; with a username, connects too, unless a connect is already on its way (Connect
 * on a server that wasn't running yet starts hosting, then goes on to connect). Returns the entry's id, and the
 * connect's error when it failed.
 */
export async function playOnMyServer(username: string): Promise<{ serverId: string; error: string | null }> {
  const status = useHost.getState().status;
  const port = status?.port ?? useHost.getState().port;
  const prefs = usePrefs.getState();
  const entry =
    prefs.servers.find((s) => isThisComputer(s.host) && s.port === port) ??
    prefs.servers.find((s) => s.id === MY_SERVER_ID) ??
    myServerEntry(port);
  if (entry.port !== port) prefs.upsertServer({ ...entry, port });
  else if (!prefs.servers.some((s) => s.id === entry.id)) prefs.upsertServer(entry);
  prefs.patch({ lastServerId: entry.id });
  const name = username.trim();
  if (!name || useHost.getState().preview) return { serverId: entry.id, error: null };
  if (useApp.getState().connection !== 'offline') {
    // already connecting (or in): that takes you in
    closeHostPanel();
    return { serverId: entry.id, error: null };
  }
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
