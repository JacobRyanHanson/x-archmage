/**
 * Connect / disconnect flow, mirroring SessionHandler + ConnectDialog of the former client
 * (docs/spec/client-behavior.md §1.6–1.7).
 */
import { bridgeApi, session, errorMessage } from '@/bridge/client';
import { useApp, type Notice } from './app';
import { shareAvatar } from './customImages';
import { currentServer, usePrefs, type ServerEntry } from './prefs';

export type GamePrefs = Record<string, unknown>;

let cachedDefaults: GamePrefs | null = null;

/** Server-relevant preferences: the old client's effective defaults with the user's overrides on top. */
export async function gamePrefs(): Promise<GamePrefs> {
  cachedDefaults ??= await bridgeApi<GamePrefs>('getDefaultGamePrefs');
  return { ...cachedDefaults, ...(usePrefs.getState().userData ?? {}) };
}

/** the server preferences' defaults (the old client's), to reset to and to tell a changed one by */
export async function defaultGamePrefs(): Promise<GamePrefs> {
  cachedDefaults ??= await bridgeApi<GamePrefs>('getDefaultGamePrefs');
  return cachedDefaults;
}

function restoreKey(host: string, username: string): string {
  return `${host.toLowerCase()}|${username}`;
}

function restoreSessions(): Record<string, string> {
  return JSON.parse(localStorage.getItem('archmage.restoreSessions') ?? '{}') as Record<string, string>;
}

function saveRestoreSession(host: string, username: string, sessionId: string | null): void {
  const all = restoreSessions();
  if (sessionId) all[restoreKey(host, username)] = sessionId;
  else delete all[restoreKey(host, username)];
  localStorage.setItem('archmage.restoreSessions', JSON.stringify(all));
}

/** the last login (no password), kept on this computer: the app logs back in with it when it starts again */
const LAST_LOGIN_KEY = 'archmage.lastLogin';
export interface LastLogin {
  server: ServerEntry;
  username: string;
}

export function lastLogin(): LastLogin | null {
  try {
    const login = JSON.parse(localStorage.getItem(LAST_LOGIN_KEY) ?? 'null') as LastLogin | null;
    return login?.server?.host && login.username ? login : null;
  } catch {
    return null;
  }
}

export function saveLastLogin(login: LastLogin | null): void {
  try {
    if (login) localStorage.setItem(LAST_LOGIN_KEY, JSON.stringify(login));
    else localStorage.removeItem(LAST_LOGIN_KEY);
  } catch {
    // no storage: nothing to log back in with
  }
}

function knownUsernames(): string {
  const { username } = usePrefs.getState();
  return username ? `,${username}` : '';
}

export async function connectToServer(
  server: ServerEntry,
  username: string,
  password: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const app = useApp.getState();
  useApp.setState({ connection: 'connecting' });
  try {
    const prefs = await gamePrefs();
    const connection = await bridgeApi(
      'newConnection',
      server.host,
      server.port,
      username,
      password,
      knownUsernames(),
      prefs,
    );
    // a reloaded page finds the bridge still logged in, which the old client never was when it connected:
    // SessionImpl.connectStart would then end that session for good (and with it the user's games), so step
    // away from it the way "Wait for me" does and let the restore id below pick it up again (User.onReconnect
    // resends the open tables and games)
    if (await session<boolean>('isConnected').catch(() => false))
      await session('connectStop', false, true).catch(() => undefined);
    const restoreId = restoreSessions()[restoreKey(server.host, username)];
    if (restoreId) await session('setRestoreSessionId', restoreId);
    void shareAvatar(); // the bridge puts it on the server when it is hosted with Archmage (sent again once connected)
    const ok = await session<boolean>('connectStart', connection);
    if (!ok) {
      const error = (await session<string | null>('getLastError')) ?? 'Unable to connect to server.';
      // keep=true: the stored restore id survives a failed attempt (SessionHandler.connect)
      await session('connectStop', false, true).catch(() => undefined);
      useApp.setState({ connection: 'offline' });
      return { ok: false, error: error || 'Unable to connect to server.' };
    }
    saveRestoreSession(server.host, username, await session<string>('getSessionId'));
    lastConnection = { server, username, password };
    // a login without a password is taken up again at the next start (a password isn't kept)
    saveLastLogin(password ? null : { server, username });
    const mainRoomId = await session<string>('getMainRoomId');
    useApp.setState({
      connection: 'online',
      username,
      serverLabel: `${server.name || server.host}`,
      mainRoomId,
    });
    // the lobby, unless the server reopened something while connecting (User.onReconnect: a game, draft or
    // tournament you are still in comes back before connectStart returns): you go back to it instead
    if (useApp.getState().route.screen === 'home') app.navigate({ screen: 'lobby' });
    return { ok: true };
  } catch (error) {
    useApp.setState({ connection: 'offline' });
    return { ok: false, error: errorMessage(error) };
  }
}

/** the newest toast's id now: what `reportConnectFailure` compares with */
export const lastNoticeId = (): number => Math.max(-1, ...useApp.getState().notices.map((n) => n.id));

/** a failed connect, as a toast, unless the bridge already said why since `before` (its message is a toast too) */
export function reportConnectFailure(error: string, before: number): void {
  const app = useApp.getState();
  if (app.notices.some((n) => n.id > before && n.tone === 'danger')) return;
  app.notify({ tone: 'danger', title: error });
}

/** the toasts since `before` give way to `notice` (a clearer word on the same failure) */
export function replaceNoticesSince(before: number, notice: Omit<Notice, 'id'>): void {
  const app = useApp.getState();
  app.notices.filter((n) => n.id > before).forEach((n) => app.dismissNotice(n.id));
  app.notify(notice);
}

/** the last successful login, kept in memory only, for "Reconnect" after a lost connection */
let lastConnection: { server: ServerEntry; username: string; password: string } | null = null;

/** the server of the last successful login (the one a lost connection was to) */
export const lastServer = (): ServerEntry | null => lastConnection?.server ?? null;

/**
 * "Connection lost" → Reconnect (CLIENT_RECONNECT → MageFrame.performConnect(true)): the same server and login
 * again; a failure is reported as a toast.
 */
export async function reconnect(): Promise<void> {
  if (!lastConnection) return;
  const { server, username, password } = lastConnection;
  const before = lastNoticeId();
  const result = await connectToServer(server, username, password);
  if (!result.ok) reportConnectFailure(result.error, before);
}

/**
 * User-initiated disconnect. `keepGames` = "Wait for me": the server keeps tables alive for a reconnect
 * (CLIENT_DISCONNECT_KEEP_GAMES); otherwise the stored restore session is dropped (CLIENT_DISCONNECT_FULL).
 */
export async function disconnect(keepGames: boolean): Promise<void> {
  await session('connectStop', false, keepGames).catch(() => undefined);
  saveLastLogin(null); // disconnected on purpose: the next start stays on the home screen
  const { username } = useApp.getState();
  const server = currentServer(usePrefs.getState());
  if (!keepGames && server && username) saveRestoreSession(server.host, username, null);
  useApp.getState().notify({
    tone: 'info',
    title: keepGames ? 'You have disconnected and have a few minutes to reconnect' : 'You have disconnected',
  });
}

/** Sends the full UserData after a preference change (updatePreferencesForServer always takes the whole object). */
export async function pushPreferencesToServer(): Promise<void> {
  if (useApp.getState().connection !== 'online') return;
  const userData = await bridgeApi('newUserData', await gamePrefs());
  await session('updatePreferencesForServer', userData);
}

export type StopTurn = 'yourTurn' | 'opponentTurn';
export type StopStep = 'upkeep' | 'draw' | 'main1' | 'beforeCombat' | 'endOfCombat' | 'main2' | 'endOfTurn';

/**
 * Toggles one per-step stop (UserSkipPrioritySteps, §7.3), persists it like the old preferences dialog did,
 * and sends the full UserData to the server (updatePreferencesForServer).
 */
export async function setStepStop(turn: StopTurn, step: StopStep, stop: boolean): Promise<void> {
  const current = await gamePrefs();
  const steps = { ...(current[turn] as Record<string, boolean>), [step]: stop };
  const prefs = usePrefs.getState();
  prefs.set('userData', { ...(prefs.userData ?? {}), [turn]: steps });
  await pushPreferencesToServer();
}

/** Stores a server-relevant preference without sending UserData (popup toggles that have their own PlayerAction). */
export function rememberGamePref(key: string, value: unknown): void {
  const prefs = usePrefs.getState();
  prefs.set('userData', { ...(prefs.userData ?? {}), [key]: value });
}
