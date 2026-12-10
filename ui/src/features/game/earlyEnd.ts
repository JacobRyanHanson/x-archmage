/**
 * Defeat the moment you are out of a game, before the server's summary (END_GAME_INFO), which only comes when the
 * whole game ends: a conceded game in a free-for-all goes on without you, and the server only acts on a concede at
 * the next priority (an AI may think for a while first). Built from the table as it stands; nothing is sent.
 */
import type { GameEndView } from '@/bridge/types';
import { useApp } from '@/state/app';
import { useGames } from '@/state/games';
import { playSound } from '@/state/sounds';

export type OutHow = 'conceded' | 'quit' | 'lost';

export function showDefeat(gameId: string, how: OutHow): void {
  const app = useApp.getState();
  const { games, logs } = useGames.getState();
  const session = games[gameId];
  const game = session?.game;
  if (!session || session.mode !== 'play' || !game || app.endedEarly[gameId]) return;
  const players = game.players ?? [];
  const me = players.find((p) => p.playerId === session.playerId);
  if (!me) return;
  const turn = game.turn ? ` on turn ${game.turn}` : '';
  const gameInfo =
    how === 'quit'
      ? `You quit the match${turn}.`
      : how === 'conceded'
        ? `You conceded${turn}.`
        : `You lost the game${turn}.`;
  const view = {
    clientPlayer: me,
    players,
    startTime: '',
    endTime: '',
    gameInfo,
    matchInfo: '', // the box says what wins the match; the prompt bar says the game goes on
    additionalInfo: '',
    won: false,
    matchView: null,
    wins: me.wins,
    loses: 0,
    winsNeeded: me.winsNeeded,
  } as unknown as GameEndView;
  app.showGameEnd({ view, log: logs[gameId] ?? [], gameId, early: true });
  playSound('lost');
}
