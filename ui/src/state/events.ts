/**
 * Routes bridge events to stores. Each case mirrors the former CallbackClientImpl / MageFrame handler
 * (docs/spec/client-behavior.md §12, game-client-behavior.md §2).
 */
import { hideLobby } from '@/features/lobby/lobby-store';
import { dropWaiting, openWaiting } from '@/features/lobby/waiting-store';
import { dropOnlineEditors, openServerEditor } from '@/features/deckeditor/editor-store';
import { dropDrafts, onDraftCallback, openDraft } from '@/features/draft/draft-store';
import { dropTournaments, showTournament } from '@/features/tournament/tournament-store';
import {
  ensureLocalServer,
  isThisComputer,
  loadHostStatus,
  receiveHostStatus,
  stoppedByYou,
} from '@/features/host/host-store';
import { loadUpdateStatus, receiveUpdateStatus } from '@/features/update/update-store';
import { bridge, bridgeApi, session } from '@/bridge/client';
import type { CallbackPayload, ChatMessage, ClientEvent, TableClientMessage } from '@/bridge/types';
import { useApp } from './app';
import { connectToServer, lastLogin, lastNoticeId, lastServer, reportConnectFailure } from './session';
import { useChats } from './chats';
import { saveGameLog } from './gameLog';
import { CHAT_SOUNDS, playSound } from './sounds';
import { showUserMessage, useGames } from './games';
import { currentHost, currentServer, usePrefs } from './prefs';
import { filterLine, levelFromSelfWhisper } from './profanity';

export function startEventRouting(): () => void {
  const offState = bridge.onState((state) => {
    if (state === 'open') {
      readyAnnounced = false;
      void refreshBridgeInfo();
      void loadHostStatus().then(resumeLastLogin);
      void loadUpdateStatus();
    }
  });
  const offEvents = bridge.on(route);
  bridge.connect();
  return () => {
    offState();
    offEvents();
  };
}

/**
 * Each time the page reaches the bridge logged out (the app started again: a restart, an update, a reload), log
 * back in as the last user on the last server, so the games in progress come back (the server's restore session);
 * a disconnect on purpose forgets it. A server on this computer is started first, as Connect does.
 */
async function resumeLastLogin(): Promise<void> {
  const login = lastLogin();
  if (!login || useApp.getState().connection !== 'offline') return;
  const server = usePrefs.getState().servers.find((s) => s.id === login.server.id) ?? login.server;
  if (isThisComputer(server.host) && !(await ensureLocalServer(server.port)).go) return;
  if (useApp.getState().connection !== 'offline') return;
  const before = lastNoticeId();
  const result = await connectToServer(server, login.username, '');
  if (!result.ok) reportConnectFailure(result.error, before);
}

/** the bridge announced its card database ready on this connection (it may come before getInfo's answer) */
let readyAnnounced = false;

/** on each (re)connect to the bridge; a database still being built is announced by its cardDatabaseReady event */
async function refreshBridgeInfo(): Promise<void> {
  const info = await bridgeApi<{ version: string; cardDatabaseReady: boolean; lastUsername?: string }>(
    'getInfo',
  );
  // the bridge remembers the last name used too: a browser that hasn't connected from this address before
  // (another browser, the app's own address) starts with it filled in
  if (info.lastUsername && !usePrefs.getState().username)
    usePrefs.getState().patch({ username: info.lastUsername });
  useApp.setState({
    bridgeVersion: info.version,
    cardDatabaseReady: info.cardDatabaseReady || readyAnnounced,
  });
}

/**
 * Any handler failure is reported like CallbackClientImpl's catch-all (showErrorDialog "General error": the
 * message and up to 10 lines of the stack), and the next event is still handled.
 */
function route(event: ClientEvent): void {
  try {
    dispatch(event);
  } catch (err) {
    generalError(err);
  }
}

function generalError(err: unknown): void {
  console.error('Callback handling failed', err);
  const text = err instanceof Error ? (err.stack ?? `${err.name}: ${err.message}`) : String(err);
  useApp.getState().showMessage('General error', text.split('\n').slice(0, 10).join('\n'));
}

function dispatch(event: ClientEvent): void {
  const app = useApp.getState();
  switch (event.type) {
    case 'feed':
      bridge.deliverFeed(event.payload.topic, event.payload.data);
      return;
    case 'cardDatabaseReady':
      readyAnnounced = true;
      useApp.setState({ cardDatabaseReady: true });
      return;
    case 'updateStatus':
      receiveUpdateStatus(event.payload);
      return;
    case 'hostStatus':
      receiveHostStatus(event.payload);
      return;
    case 'connected':
      return;
    case 'disconnected':
      onDisconnected(event.payload.askToReconnect, event.payload.keepMySessionActive);
      return;
    case 'message':
      // the session's own errors (SessionImpl: can't connect, network, server and game errors): a toast
      app.notify({ tone: 'danger', title: event.payload.message });
      return;
    case 'callback':
      onCallback(event.payload);
      return;
  }
}

/** MageFrame.disconnected: close game-like screens, leave the lobby, offer a reconnect when asked. */
function onDisconnected(askToReconnect: boolean, keepMySessionActive: boolean): void {
  const games = useGames.getState();
  for (const gameId of Object.keys(games.games)) games.close(gameId);
  hideLobby();
  dropWaiting();
  dropTournaments();
  dropDrafts();
  dropOnlineEditors();
  useChats.getState().reset();
  useApp.setState((s) => ({
    // a connect in progress first steps away from a session the bridge still holds (connectToServer); that
    // disconnect is part of the attempt, which says itself how it ends
    connection: s.connection === 'connecting' ? 'connecting' : 'offline',
    mainRoomId: null,
    route: { screen: 'home' },
    // no reconnect offer when you stopped the server yourself (hosting it on this computer)
    // (the server of this page's last login, else the one chosen on the login page)
    reconnectOffer:
      askToReconnect && !stoppedByYou(lastServer() ?? currentServer(usePrefs.getState()) ?? null)
        ? { keepMySessionActive }
        : null,
  }));
}

function onCallback(payload: CallbackPayload): void {
  const app = useApp.getState();
  const games = useGames.getState();
  switch (payload.method) {
    case 'CHATMESSAGE':
      onChat(payload.objectId, payload.data);
      return;
    case 'SERVER_MESSAGE':
      // in the log of each game you have open; with none, a box as before
      if (!payload.data) return;
      if (Object.keys(games.games).length)
        for (const gameId of Object.keys(games.games))
          games.appendNote(gameId, 'SERVER', payload.data.message);
      else app.showMessage('Server message', payload.data.message);
      return;
    case 'SHOW_USERMESSAGE':
      if (payload.data.length === 2) showUserMessage(payload.data[0] ?? '', payload.data[1] ?? '');
      return;
    case 'USER_REQUEST_DIALOG':
      app.pushUserRequest(payload.data);
      return;
    case 'JOINED_TABLE':
      // the waiting dialog closes itself once its poll sees the table start
      void openWaiting(payload.data.roomId, payload.data.currentTableId, payload.data.flag).catch(
        () => undefined,
      );
      return;
    case 'START_GAME':
      startGame(payload.data).catch(generalError);
      return;
    case 'WATCHGAME':
      watchGame(payload.objectId, payload.data).catch(generalError);
      return;
    case 'REPLAY_GAME':
      games.open(payload.objectId, { mode: 'replay' });
      app.navigate({ screen: 'game', gameId: payload.objectId });
      session('startReplay', payload.objectId).catch(generalError);
      return;
    case 'GAME_ERROR':
      app.showMessage('Game error', withRecentLog(payload.objectId, payload.data ?? 'null'));
      return;
    case 'END_GAME_INFO': {
      // the callback names its game (GameSessionPlayer.endGameInfo); an older game over is the fallback
      const { games: open, logs } = useGames.getState();
      const gameId = open[payload.objectId]
        ? payload.objectId
        : Object.values(open).find((g) => g.mode === 'play' && g.over)?.gameId;
      const log = (gameId && logs[gameId]) || [];
      // a Defeat shown early (you conceded): the server's summary takes its place while it shows; once closed,
      // the table's prompt tells the end instead
      const early = !!gameId && !!app.endedEarly[gameId];
      if (!early || app.gameEnd?.gameId === gameId) app.showGameEnd({ view: payload.data, log, gameId });
      if (!early) playSound(payload.data.won ? 'won' : 'lost'); // GameEndDialog
      if (usePrefs.getState().gameLogAutoSave && log.length)
        saveGameLog(payload.data, log, app.username).catch((err: unknown) =>
          app.showMessage('Error writing gamelog', `Error while writing game log to file\n\n${String(err)}`),
        );
      return;
    }
    case 'START_DRAFT':
      // a new panel each time (MageFrame.showDraft); joining it starts the draft once everyone has
      app.navigate({ screen: 'draft', draftId: payload.objectId });
      void openDraft(payload.data.currentTableId, payload.objectId).catch(() => undefined);
      return;
    case 'START_TOURNAMENT':
    case 'SHOW_TOURNAMENT':
      if (payload.method === 'START_TOURNAMENT') playSound('tournamentStarted'); // SHOW_TOURNAMENT: no sound
      // an open panel is shown again; a new one joins the tournament and its chat (MageFrame.showTournament)
      app.navigate({
        screen: 'tournament',
        tournamentId: payload.objectId,
        tableId: payload.data.currentTableId,
      });
      void showTournament(payload.data.currentTableId, payload.objectId).catch(() => undefined);
      return;
    case 'SIDEBOARD':
    case 'CONSTRUCT':
    case 'VIEW_LIMITED_DECK':
      // a request for an editor already open (the same window name) only brings it forward
      openServerEditor(payload.method, payload.data);
      return;
    default:
      if (payload.method.startsWith('GAME_') || payload.method.startsWith('REPLAY_')) games.handle(payload);
      else if (payload.method.startsWith('DRAFT_'))
        onDraftCallback(payload.method, payload.objectId, (payload as { data?: unknown }).data);
  }
}

/** showGame + reconnect fix: chat, joinGame, then init with early data and ask the server to resend. */
async function startGame(message: TableClientMessage): Promise<void> {
  const gameId = message.gameId;
  const games = useGames.getState();
  games.open(gameId, {
    mode: 'play',
    playerId: message.playerId,
    tableId: message.currentTableId,
    parentTableId: message.parentTableId,
  });
  useApp.getState().navigate({ screen: 'game', gameId });
  const chatId = await session<string | null>('getGameChatId', gameId);
  if (chatId) {
    games.setChat(gameId, chatId);
    await session('joinChat', chatId);
  }
  const joined = await session<boolean>('joinGame', gameId);
  if (!joined) {
    games.close(gameId);
    return;
  }
  playSound('gameStarted'); // GamePanel.showGame, once joined
  // reconnect fix (§1.2): the old client checked isMissGameData() once joinGame returned. Its UI thread was blocked
  // in the join, so the new pane was still empty whenever first game data had arrived, and a prompt sent before
  // START_GAME (dropped there, as by the bridge) was re-fired by the random UUID. The bridge sends the first data
  // (as GAME_INIT) to a screen that has none, and says whether there was any.
  if (await bridgeApi<boolean>('resendFirstGameData', gameId))
    await session('sendPlayerUUID', gameId, crypto.randomUUID());
}

async function watchGame(gameId: string, message: TableClientMessage): Promise<void> {
  const games = useGames.getState();
  games.open(gameId, {
    mode: 'watch',
    tableId: message.currentTableId,
    parentTableId: message.parentTableId,
  });
  useApp.getState().navigate({ screen: 'game', gameId });
  const chatId = await session<string | null>('getGameChatId', gameId);
  if (chatId) {
    games.setChat(gameId, chatId);
    await session('joinChat', chatId);
  }
  if (!(await session<boolean>('watchGame', gameId))) games.close(gameId);
}

/**
 * A CHATMESSAGE, or a message the client makes itself (the ignore commands' answers). Talk and whispers from
 * ignored users are dropped (IgnoreList, per server host); a whisper to yourself can set the profanity filter,
 * which then applies to the lines that arrive (ChatPanelBasic.receiveMessage).
 */
export function onChat(chatId: string, message: ChatMessage): void {
  const prefs = usePrefs.getState();
  if (message.username && ['TALK', 'WHISPER_FROM'].includes(String(message.messageType))) {
    const host = currentHost(prefs);
    if ((prefs.ignoreList[host] ?? []).includes(message.username)) return;
  }
  const me = useApp.getState().username ?? '';
  if (String(message.messageType) === 'WHISPER_FROM' && message.username.toLowerCase() === me.toLowerCase()) {
    const level = levelFromSelfWhisper(message.message);
    if (level) prefs.set('profanityFilter', level);
  }
  const line = filterLine(message, me, usePrefs.getState().profanityFilter);
  const inGame = useGames.getState().appendChat(chatId, line);
  const inPanel = !inGame && !!useChats.getState().messages[chatId];
  if (inPanel) useChats.getState().append(chatId, line);
  // its sound, only when a panel shows this chat (CallbackClientImpl :176-191)
  const sound = message.soundToPlay ? CHAT_SOUNDS[String(message.soundToPlay)] : undefined;
  if (sound && (inGame || inPanel)) playSound(sound);
}

function withRecentLog(gameId: string, error: string): string {
  const log = useGames.getState().logs[gameId] ?? [];
  const lines = log.slice(-20).map((entry) => entry.message.replace(/<[^>]*>/g, ''));
  return lines.length ? `${error}\nLast game logs:\n${lines.join('\n')}` : error;
}
