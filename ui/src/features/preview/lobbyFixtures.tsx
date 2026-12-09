/** The lobby preview: a busy server's tables, players and chat, no server needed. */
import { useEffect, useState } from 'react';
import type {
  ChatMessage,
  GameTypeView,
  MatchView,
  RoomUsersView,
  SeatView,
  TableView,
  TournamentTypeView,
} from '@/bridge/types';
import { seedDecks } from '@/features/decks/library';
import { LobbyScreen } from '@/features/lobby/LobbyScreen';
import { useLobby } from '@/features/lobby/lobby-store';
import { seedTableChoices, seedTournamentChoices } from '@/features/lobby/tableChoices';
import { useWaiting } from '@/features/lobby/waiting-store';
import { useApp } from '@/state/app';
import { useChats } from '@/state/chats';

const ago = (minutes: number) => new Date(Date.now() - minutes * 60000).toISOString();

function table(i: number, t: Partial<TableView>): TableView {
  return {
    tableId: `t${i}`,
    gameType: 'Two Player Duel',
    deckType: 'Constructed - Modern',
    tableName: `Table ${i}`,
    controllerName: 'Mizzix',
    additionalInfoShort: 'Wins:2 Time: 20m',
    additionalInfoFull: 'Wins needed: 2 · Time limit: 20 minutes · Mulligan: London',
    createTime: ago(i * 4),
    tableState: 'WAITING',
    skillLevel: 'CASUAL',
    tableStateText: 'Waiting for players',
    seatsInfo: '1/2',
    isTournament: false,
    seats: [],
    games: [],
    quitRatio: '100',
    minimumRating: '0',
    limited: false,
    rated: false,
    passworded: false,
    spectatorsAllowed: true,
    ...t,
  };
}

const TABLES: TableView[] = [
  table(1, { tableName: 'Modern, any deck welcome', controllerName: 'Lyra' }),
  table(2, {
    tableName: 'cEDH pod',
    gameType: 'Commander Free For All',
    deckType: 'Commander',
    controllerName: 'Krenko, Yisan',
    seatsInfo: '2/4',
    skillLevel: 'SERIOUS',
    additionalInfoShort: 'Wins:1 Time: 60m',
  }),
  table(3, {
    tableName: 'Pauper league practice',
    deckType: 'Constructed - Pauper',
    controllerName: 'Teferi',
    passworded: true,
  }),
  table(4, {
    tableName: 'Cube draft, 8 seats',
    gameType: 'Booster Draft Elimination',
    deckType: 'Limited',
    controllerName: 'Jace',
    seatsInfo: '5/8',
    isTournament: true,
    limited: true,
    additionalInfoShort: 'Vintage Cube · 3 boosters',
  }),
  table(5, {
    tableName: 'Legacy, rated',
    deckType: 'Constructed - Legacy',
    controllerName: 'Urza',
    rated: true,
    skillLevel: 'SERIOUS',
    quitRatio: '10',
    minimumRating: '1600',
  }),
  table(6, {
    tableName: 'New player, be nice',
    deckType: 'Constructed - Standard',
    controllerName: 'Ajani',
    skillLevel: 'BEGINNER',
  }),
  table(7, {
    tableName: 'Modern',
    controllerName: 'Mizzix, Lyra',
    seatsInfo: '2/2',
    tableState: 'DUELING',
    tableStateText: 'Dueling',
    games: ['g1'],
  }),
  table(8, {
    tableName: 'Pioneer bo3',
    deckType: 'Constructed - Pioneer',
    controllerName: 'Nissa, Chandra',
    seatsInfo: '2/2',
    tableState: 'DUELING',
    tableStateText: 'Dueling',
    games: ['g2'],
  }),
  table(9, {
    tableName: 'Sealed Sunday',
    gameType: 'Sealed Elimination',
    deckType: 'Limited',
    controllerName: 'Sorin',
    seatsInfo: '6/6',
    isTournament: true,
    tableState: 'CONSTRUCTING',
    tableStateText: 'Constructing',
    additionalInfoShort: 'Bloomburrow · 6 boosters',
  }),
  table(10, {
    tableName: 'Brawl',
    gameType: 'Free For All',
    deckType: 'Brawl',
    controllerName: 'Kiora, Vraska, Gideon',
    seatsInfo: '3/4',
    skillLevel: 'BEGINNER',
  }),
];

const FINISHED: MatchView[] = [
  {
    tableId: 'f1',
    matchId: 'm1',
    matchName: 'Modern',
    gameType: 'Two Player Duel',
    deckType: 'Constructed - Modern',
    games: ['r1', 'r2', 'r3'],
    result: 'Lyra 2 - 1 Mizzix',
    players: 'Lyra, Mizzix',
    startTime: ago(70),
    endTime: ago(22),
    replayAvailable: true,
    isTournament: false,
    rated: true,
  },
  {
    tableId: 'f2',
    matchId: 'm2',
    matchName: 'Cube',
    gameType: 'Booster Draft Elimination',
    deckType: 'Limited',
    games: [],
    result: 'Jace won the tournament',
    players: 'Jace, Urza, Teferi, Sorin',
    startTime: ago(190),
    endTime: ago(35),
    replayAvailable: false,
    isTournament: true,
    rated: false,
  },
];

const NAMES = [
  'Archmage',
  'Mizzix',
  'Lyra',
  'Krenko',
  'Yisan',
  'Teferi',
  'Jace',
  'Urza',
  'Ajani',
  'Nissa',
  'Chandra',
  'Sorin',
  'Kiora',
  'Vraska',
  'Gideon',
];
const FLAGS = ['us', 'de', 'gb', 'fr', 'jp', 'br', 'world', 'ca', 'se', 'pl'];
const USERS: RoomUsersView = {
  numberActiveGames: 7,
  numberGameThreads: 7,
  numberMaxGames: 100,
  usersView: NAMES.map((name, i) => ({
    flagName: FLAGS[i % FLAGS.length]!,
    userName: name,
    matchHistory: `${12 + i * 3} (${i % 3} quit)`,
    matchQuitRatio: i % 4,
    tourneyHistory: `${i}`,
    tourneyQuitRatio: 0,
    infoGames: i % 3 === 0 ? '' : `Modern ${(i % 2) + 1}`,
    infoPing: `${20 + i * 7} ms`,
    generalRating: 1500 + i * 13,
    constructedRating: 1480 + i * 11,
    limitedRating: 1500 - i * 5,
  })),
};

const line = (username: string, message: string, minutes: number, type = 'TALK'): ChatMessage =>
  ({
    username,
    message,
    time: ago(minutes),
    turnInfo: '',
    color: 'BLACK',
    soundToPlay: null,
    messageType: type,
  }) as unknown as ChatMessage;

const CHAT: ChatMessage[] = [
  line('', 'Welcome to the server! Please be nice to new players.', 30, 'STATUS'),
  line('Lyra', 'anyone up for modern? table is open', 12),
  line('Krenko', 'need two more for the commander pod, casual-ish power', 9),
  line('Archmage', 'joining after this game', 6),
  line('Mizzix', 'gl hf', 4),
  line('', 'Teferi has joined the lobby', 3, 'STATUS'),
];

const duel = (name: string): GameTypeView => ({
  name,
  minPlayers: 2,
  maxPlayers: 2,
  numTeams: 0,
  playersPerTeam: 0,
  useRange: false,
  useAttackOption: false,
});
const ffa = (name: string): GameTypeView => ({
  name,
  minPlayers: 3,
  maxPlayers: 10,
  numTeams: 0,
  playersPerTeam: 0,
  useRange: true,
  useAttackOption: true,
});
const GAME_TYPES: GameTypeView[] = [
  duel('Two Player Duel'),
  ffa('Free For All'),
  { ...duel('Two Headed Giant'), minPlayers: 4, maxPlayers: 4, numTeams: 2, playersPerTeam: 2 },
  duel('Commander Two Player Duel'),
  ffa('Commander Free For All'),
  duel('Brawl Two Player Duel'),
  ffa('Brawl Free For All'),
  duel('Oathbreaker Two Player Duel'),
  ffa('Oathbreaker Free For All'),
  duel('Momir Basic Two Player Duel'),
  duel('Tiny Leaders Two Player Duel'),
];
const DECK_TYPES = [
  'Constructed - Standard',
  'Constructed - Pioneer',
  'Constructed - Modern',
  'Constructed - Legacy',
  'Constructed - Vintage',
  'Constructed - Pauper',
  'Constructed - Freeform',
  'Variant Magic - Commander',
  'Variant Magic - Duel Commander',
  'Variant Magic - Brawl',
  'Variant Magic - Oathbreaker',
  'Variant Magic - Momir Basic',
  'Limited',
];
const tourney = (name: string, t: Partial<TournamentTypeView>): TournamentTypeView => ({
  name,
  minPlayers: 2,
  maxPlayers: 16,
  numBoosters: 0,
  draft: false,
  limited: false,
  cubeBooster: false,
  elimination: true,
  random: false,
  reshuffled: false,
  richMan: false,
  jumpstart: false,
  ...t,
});
const draft = { draft: true, limited: true, numBoosters: 3 };
const TOURNAMENT_TYPES: TournamentTypeView[] = [
  tourney('Constructed Elimination', {}),
  tourney('Constructed Swiss', { elimination: false }),
  tourney('Booster Draft Elimination', draft),
  tourney('Booster Draft Swiss', { ...draft, elimination: false }),
  tourney('Booster Draft Elimination (Cube)', { ...draft, cubeBooster: true }),
  tourney('Booster Draft Elimination (Random)', { ...draft, random: true }),
  tourney('Booster Draft Elimination (Rich Man)', { ...draft, richMan: true }),
  tourney('Sealed Elimination', { limited: true, numBoosters: 6 }),
  tourney('Sealed Swiss', { limited: true, numBoosters: 6, elimination: false }),
  tourney('Jumpstart Elimination (Custom)', { limited: true, jumpstart: true, numBoosters: 2 }),
];
const SETS = [
  ['FDN', 'Foundations'],
  ['DSK', 'Duskmourn: House of Horror'],
  ['BLB', 'Bloomburrow'],
  ['MH3', 'Modern Horizons 3'],
  ['OTJ', 'Outlaws of Thunder Junction'],
  ['MKM', 'Murders at Karlov Manor'],
  ['LCI', 'The Lost Caverns of Ixalan'],
  ['WOE', 'Wilds of Eldraine'],
  ['LTR', 'The Lord of the Rings: Tales of Middle-earth'],
  ['MOM', 'March of the Machine'],
  ['ONE', 'Phyrexia: All Will Be One'],
  ['DMU', 'Dominaria United'],
].map(([code, name]) => ({ code: code!, name: name! }));

const DECKS = [
  'Mono-Red Goblins.dck',
  'Azorius Control.dck',
  'Commander/Krenko, Mob Boss.dck',
  'Pauper Elves.dck',
];

const seat = (playerName: string, s: Partial<SeatView> = {}): SeatView => ({
  flagName: 'us',
  playerId: playerName,
  playerName,
  playerType: 'HUMAN',
  history: '',
  generalRating: 1500,
  constructedRating: 1500,
  limitedRating: 1500,
  ...s,
});
const OPEN = seat('', {
  playerId: null as unknown as string,
  flagName: '',
  generalRating: 0,
  constructedRating: 0,
  limitedRating: 0,
});
const WAITING = [
  {
    roomId: 'preview',
    tableId: 'w1',
    isTournament: false,
    chatId: 'table-chat-1',
    isOwner: true,
    table: table(90, {
      tableName: 'Friday Commander',
      gameType: 'Commander Free For All',
      deckType: 'Variant Magic - Commander',
      controllerName: 'Archmage',
      tableState: 'READY_TO_START',
      seats: [
        seat('Archmage', { flagName: 'de', constructedRating: 1612, history: 'Matches: 41 (quit 2%)' }),
        seat('Computer 2', { playerType: 'COMPUTER_MAD' }),
        seat('Lyra', { flagName: 'gb', constructedRating: 1544, history: 'Matches: 112 (quit 0%)' }),
        seat('Krenko', { flagName: 'fr', constructedRating: 1490, history: 'Matches: 8 (quit 12%)' }),
      ],
    }),
  },
  {
    roomId: 'preview',
    tableId: 'w2',
    isTournament: false,
    chatId: 'table-chat-2',
    isOwner: false,
    table: table(91, {
      tableName: 'Modern, any deck welcome',
      deckType: 'Constructed - Modern',
      controllerName: 'Mizzix',
      tableState: 'WAITING',
      seats: [
        seat('Mizzix', { flagName: 'jp', history: 'Matches: 57 (quit 1%)' }),
        seat('Archmage', { flagName: 'de' }),
        OPEN,
      ],
    }),
  },
];

export function PreviewLobby({
  newTable = false,
  newTournament = false,
  join = false,
  waiting = false,
}: {
  newTable?: boolean;
  newTournament?: boolean;
  join?: boolean;
  waiting?: boolean;
}) {
  // module caches the dialog reads, not stores, so they can be seeded while rendering
  useState(() => {
    seedTableChoices({
      gameTypes: GAME_TYPES,
      deckTypes: DECK_TYPES,
      playerTypes: ['HUMAN', 'COMPUTER_MONTE_CARLO', 'COMPUTER_MAD', 'COMPUTER_DRAFT_BOT'],
    });
    seedDecks(DECKS);
    seedTournamentChoices({
      tournamentTypes: TOURNAMENT_TYPES,
      gameTypes: GAME_TYPES.filter((g) => g.minPlayers === 2 && g.maxPlayers === 2),
      deckTypes: DECK_TYPES,
      playerTypes: ['HUMAN', 'COMPUTER_MONTE_CARLO', 'COMPUTER_MAD', 'COMPUTER_DRAFT_BOT'],
      draftCubes: ['Legacy Cube', 'Vintage Cube', 'MTGO Vintage Cube', 'Cube From Deck'],
      sets: SETS,
    });
    return null;
  });
  useEffect(() => {
    useApp.setState({ username: 'Archmage', serverLabel: 'XMage Beta (public)', mainRoomId: 'preview' });
    useChats.getState().open('lobby-chat');
    for (const message of CHAT) useChats.getState().append('lobby-chat', message);
    if (waiting) {
      useChats.getState().open('table-chat-1');
      useChats.getState().open('table-chat-2');
      useChats.getState().append('table-chat-1', line('Lyra', 'ready when you are', 1));
      useChats.getState().append('table-chat-1', line('', 'Krenko has joined the table', 1, 'STATUS'));
      useWaiting.setState({ tables: WAITING });
    }
    useLobby.setState({
      testMode: waiting,
      roomId: 'preview',
      chatId: 'lobby-chat',
      tables: TABLES,
      finished: FINISHED,
      users: USERS,
      serverMessages: [
        'Welcome to XMage Beta! Report bugs at https://github.com/magefree/mage/issues',
        'Server restarts every day at 06:00 UTC.',
      ],
      loaded: true,
    });
    return () => {
      useChats.getState().close('lobby-chat');
      useWaiting.setState({ tables: [] });
      useChats.getState().close('table-chat-1');
      useChats.getState().close('table-chat-2');
      useLobby.setState({
        tables: [],
        finished: [],
        users: null,
        serverMessages: [],
        chatId: null,
        roomId: null,
      });
    };
  }, [waiting]);
  return (
    <LobbyScreen
      live={false}
      newTable={newTable}
      newTournament={newTournament}
      joinTable={join ? TABLES[2] : undefined}
    />
  );
}
