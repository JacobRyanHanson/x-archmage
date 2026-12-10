/**
 * The open tournament panels (TournamentPanel, docs/spec/client-behavior.md §7). START_TOURNAMENT / SHOW_TOURNAMENT
 * opens one: its chat is joined and the player joins the tournament (required: the tournament waits for every
 * human). It is watched only while its screen is showing (the bridge reads it every 2 s and pushes it when it
 * changed, Feeds.java). Closing leaves the chat but not the tournament.
 */
import { create } from 'zustand';
import { bridge, session } from '@/bridge/client';
import type { TournamentView } from '@/bridge/types';
import { useApp } from '@/state/app';
import { joinChat, leaveChat, useChats } from '@/state/chats';
import { recordPatcher } from '@/state/records';

export interface OpenTournament {
  tournamentId: string;
  tableId: string;
  chatId: string;
  /** the view as last pushed (null until the first) */
  view: TournamentView | null;
  /** Date.now() when `view` arrived, to run its clocks on until the next one */
  receivedAt: number;
}

export const useTournaments = create<{ open: Record<string, OpenTournament> }>(() => ({ open: {} }));

const patch = recordPatcher(useTournaments, 'open');

const opening = new Set<string>();

/** MageFrame.showTournament → TournamentPanel.showTournament: reuse an open panel, else chat id, join, chat */
export async function showTournament(tableId: string, tournamentId: string): Promise<void> {
  if (useTournaments.getState().open[tournamentId] || opening.has(tournamentId)) return;
  opening.add(tournamentId);
  try {
    const chatId = await session<string | null>('getTournamentChatId', tournamentId);
    const joined = await session<boolean>('joinTournament', tournamentId);
    if (!joined || !chatId) {
      leaveScreen(tournamentId);
      return;
    }
    await joinChat(chatId);
    useTournaments.setState((s) => ({
      open: {
        ...s.open,
        [tournamentId]: { tournamentId, tableId, chatId, view: null, receivedAt: 0 },
      },
    }));
  } finally {
    opening.delete(tournamentId);
  }
}

/**
 * UpdateTournamentTask, while the panel is on screen: the bridge reads getTournament now and every 2 s and pushes the
 * view when it changed, but not for its server clock alone: the clocks run on from when the view arrived. A null
 * answer (or a failed call) keeps the last view. Returns the stop function.
 */
export function watchTournament(tournamentId: string): () => void {
  const topic = `tournament:${tournamentId}`;
  const offFeed = bridge.onFeed<TournamentView | null>(topic, (view) => {
    if (!view) return;
    patch(tournamentId, { view, receivedAt: Date.now() });
  });
  const unwatch = bridge.watch(topic);
  return () => {
    offFeed();
    unwatch();
  };
}

/** Close Window (hideTournament): leave the chat and drop the panel; the seat in the tournament is kept */
export function closeTournament(tournamentId: string): void {
  const entry = useTournaments.getState().open[tournamentId];
  if (entry) {
    leaveChat(entry.chatId);
    useTournaments.setState((s) => {
      const { [tournamentId]: _gone, ...rest } = s.open;
      return { open: rest };
    });
  }
  leaveScreen(tournamentId);
}

/** the connection is gone: forget every panel without asking the server */
export function dropTournaments(): void {
  for (const t of Object.values(useTournaments.getState().open)) useChats.getState().close(t.chatId);
  useTournaments.setState({ open: {} });
}

/** Quit Tournament, after the confirm (CLIENT_QUIT_TOURNAMENT). The panel stays; the next view hides the button. */
export async function quitTournament(tournamentId: string): Promise<void> {
  await session('quitTournament', tournamentId);
}

/** the open panel of the tournament played at this table, if any */
export function tournamentOfTable(tableId: string | null | undefined): OpenTournament | null {
  if (!tableId) return null;
  return Object.values(useTournaments.getState().open).find((t) => t.tableId === tableId) ?? null;
}

function leaveScreen(tournamentId: string): void {
  const app = useApp.getState();
  if (app.route.screen === 'tournament' && app.route.tournamentId === tournamentId)
    app.navigate({ screen: 'lobby' });
}

/* ------------------------------------------------------------------ display */

/** Format.getDuration: h:mm:ss */
export function hms(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * A running game's state with its duration run on: the server writes "Dueling (0:12:05)" when the data is read, and
 * the data now comes only when something changes, so the clock runs on from there.
 */
export function runOnDuration(state: string, sinceMs: number): string {
  const match = /\((\d+):(\d{2}):(\d{2})\)/.exec(state);
  if (!match || !state.startsWith('Dueling')) return state;
  const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + sinceMs / 1000;
  return state.replace(match[0], `(${hms(seconds)})`);
}

const time = (value: string | null | undefined) => (value ? new Date(value).getTime() : NaN);

/**
 * The state line (TournamentPanel.update): construction counts down, drafting and dueling count up, all by the
 * server's clock. `sinceView` is how long ago the view arrived, so the clock keeps running between views.
 */
export function stateText(view: TournamentView, sinceView = 0): string {
  const step = (time(view.serverTime) - time(view.stepStartTime) + sinceView) / 1000;
  const known = Number.isFinite(step);
  let text = view.tournamentState;
  if (view.tournamentState === 'Constructing') {
    text = `Constructing (${known ? hms(view.constructionTime - step) : ''})`;
  } else if (view.tournamentState === 'Dueling' || view.tournamentState === 'Drafting') {
    text = `${view.tournamentState} (${known ? hms(step) : ''})`;
  }
  return view.runningInfo ? `${text}, ${view.runningInfo}` : text;
}

/** Quit Tournament shows while it runs and you are in it and have not quit */
export function canQuit(view: TournamentView | null, me: string | null): boolean {
  if (!view || view.endTime) return false;
  const row = view.players.find((p) => p.name === me);
  return Boolean(row && !row.quit);
}

/** Watch is offered for a running game when the tournament allows watching */
export const canWatch = (view: TournamentView, state: string) =>
  view.watchingAllowed && state.startsWith('Dueling');
