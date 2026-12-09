/** A Swiss booster draft in its second round, for the tournament panel's preview. */
import { useEffect } from 'react';
import type { ChatMessage, TournamentGameView, TournamentPlayerView, TournamentView } from '@/bridge/types';
import { TournamentScreen } from '@/features/tournament/TournamentScreen';
import { useTournaments } from '@/features/tournament/tournament-store';
import { useApp } from '@/state/app';
import { useChats } from '@/state/chats';

/** the way the bridge writes a java.util.Date: an ISO-8601 instant in UTC (Json.ISO_DATE) */
const javaDate = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

const player = (
  name: string,
  flagName: string,
  points: number,
  results: string,
  state: string,
  history: string,
  quit = false,
): TournamentPlayerView => ({ name, flagName, points, results, state, history, quit });

const game = (roundNum: number, players: string, state: string, result = '', n = 0): TournamentGameView => ({
  roundNum,
  players,
  state,
  result,
  matchId: `match-${roundNum}-${n}`,
  gameId: `game-${roundNum}-${n}`,
  tableId: `table-${roundNum}-${n}`,
});

const VIEW: TournamentView = {
  tournamentName: 'Friday night draft',
  tournamentType: 'Booster Draft Swiss 3 rounds',
  tournamentState: 'Dueling',
  startTime: javaDate(74),
  endTime: '',
  stepStartTime: javaDate(14),
  serverTime: javaDate(0),
  constructionTime: 600,
  watchingAllowed: true,
  runningInfo: '',
  players: [
    player('Lyra', 'de', 3, 'R1 Krenko [2-0] ', 'Dueling', 'Matches: 112 (quit 0%)'),
    player('Archmage', 'us', 3, 'R1 Mizzix [2-1] ', 'Dueling', 'Matches: 23 (quit 4%)'),
    player('Nissa', 'br', 3, 'R1 Teferi [2-1] ', 'Waiting for next round', 'Matches: 48 (quit 2%)'),
    player('Jhoira', 'fr', 3, 'R1 Computer 7 [2-0] ', 'Dueling', 'Matches: 9 (quit 0%)'),
    player('Krenko', 'au', 0, 'R1 Lyra [0-2] ', 'Dueling', 'Matches: 230 (quit 1%)'),
    player('Mizzix', 'jp', 0, 'R1 Archmage [1-2] ', 'Dueling', 'Matches: 57 (quit 1%)'),
    player('Teferi', '', 0, 'R1 Nissa [1-2] ', 'Canceled', 'Matches: 3 (quit 33%)', true),
    player('Computer 7', '', 0, 'R1 Jhoira [0-2] ', 'Dueling', ''),
  ],
  rounds: [
    {
      games: [
        game(1, 'Lyra - Krenko', 'Finished (0:18:02)', 'Player Lyra is the winner', 0),
        game(1, 'Lyra - Krenko', 'Finished (0:22:47)', 'Player Lyra is the winner', 1),
        game(1, 'Archmage - Mizzix', 'Finished (0:24:10)', 'Player Archmage is the winner', 2),
        game(1, 'Archmage - Mizzix', 'Finished (0:19:33)', 'Player Mizzix is the winner', 3),
        game(1, 'Archmage - Mizzix', 'Finished (0:15:51)', 'Player Archmage is the winner', 4),
        game(1, 'Nissa - Teferi', 'Finished (0:31:05)', 'Game is a draw', 5),
        game(1, 'Jhoira - Computer 7', 'Finished (0:09:12)', 'Player Jhoira is the winner', 6),
      ],
    },
    {
      games: [
        game(2, 'Lyra - Archmage', 'Dueling (0:13:40)', '', 0),
        game(2, 'Jhoira - Krenko', 'Finished (0:11:26)', 'Player Krenko is the winner', 1),
        game(2, 'Jhoira - Krenko', 'Dueling (0:02:14)', '', 2),
        game(2, 'Mizzix - Computer 7', 'Dueling (0:13:38)', '', 3),
      ],
    },
  ],
};

const line = (username: string, message: string, type = 'TALK'): ChatMessage =>
  ({
    username,
    message,
    time: javaDate(3),
    turnInfo: '',
    color: 'BLACK',
    soundToPlay: null,
    messageType: type,
  }) as unknown as ChatMessage;

export function PreviewTournament() {
  useEffect(() => {
    useApp.setState({ username: 'Archmage' });
    useChats.getState().open('tournament-chat');
    for (const message of [
      line('', 'Archmage has joined the tournament', 'STATUS'),
      line('', 'Teferi has quit the tournament', 'STATUS'),
      line('Lyra', 'gl all, that last pack was wild'),
      line('Krenko', 'gg Lyra'),
    ])
      useChats.getState().append('tournament-chat', message);
    useTournaments.setState({
      open: {
        preview: {
          tournamentId: 'preview',
          tableId: 'preview-table',
          chatId: 'tournament-chat',
          view: VIEW,
          receivedAt: Date.now(),
        },
      },
    });
    return () => {
      useChats.getState().close('tournament-chat');
      useTournaments.setState({ open: {} });
    };
  }, []);
  return <TournamentScreen tournamentId="preview" live={false} />;
}
