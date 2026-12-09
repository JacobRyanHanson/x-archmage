/**
 * Fixture-driven previews of key screens. Game actions in a preview go nowhere (no game on the server).
 */
import { useEffect, useLayoutEffect, useMemo } from 'react';
import { GameTable } from '@/features/game/GameScreen';
import { HomeScreen } from '@/features/home/HomeScreen';
import { PreviewLobby } from './lobbyFixtures';
import { PreviewDraft } from './draftFixtures';
import { PreviewEditor } from './editorFixtures';
import { PreviewTournament } from './tournamentFixtures';
import { HOST_FIXTURES } from './hostFixtureData';
import { PreviewHost } from './hostFixtures';
import { useApp } from '@/state/app';
import { useGames, type GameSession } from '@/state/games';
import { PermanentSheet } from './PermanentSheet';
import { PromptSheet } from './PromptSheet';
import {
  fixtureCard,
  permanent,
  playable,
  previewGame,
  previewMultiplayer,
  type PreviewSession,
} from './fixtures';
import type { PrintingName } from './printings';

const SCREENS: Record<string, string> = {
  game: 'Game table — combat, stack, playable hand',
  'game-target': 'Game table — choosing a target',
  'game-choice': 'Game table — ability picker',
  'game-main': 'Phase bar — your first main phase',
  'game-opp': "Phase bar — opponent's upkeep",
  'game-long': 'Prompt — a long question over the hand',
  'game-zone': "Zone window — a fourteen-card graveyard (click Mizzix's graveyard)",
  'game-stack': 'Stack — twelve spells and abilities',
  'game-status': 'Game table — every player status at once',
  permanents: 'Battlefield — every permanent state',
  prompts: 'Prompt pill — every mode',
  'hand-big': 'Hand — twelve cards, some playable, one special action',
  'hand-50': 'Hand — fifty cards',
  'hand-choose': 'Hand — choosing cards to discard',
  'hand-tabs': "Hand — another player's revealed hand as a tab",
  'hand-empty': 'Hand — empty',
  'dlg-color': 'Dialog — choose a colour',
  'dlg-type': 'Dialog — choose a creature type (searchable list)',
  'dlg-dungeon': 'Dialog — choose a dungeon (card hints on hover)',
  'dlg-pile': 'Dialog — choose a pile (Fact or Fiction)',
  'dlg-amount': 'Dialog — choose a number (X)',
  'dlg-multi': 'Dialog — divide damage',
  'dlg-cards': 'Dialog — choose cards from your library',
  'game-end': 'End of game — you won (match continues)',
  'game-end-lost': 'End of game — you lost the match',
  'game-3p': 'Multiplayer — 3 players',
  'game-5p': 'Multiplayer — 5 players',
  'game-3p-quiet': 'Multiplayer — 3 players, main phase (no combat, empty stack)',
  'game-5p-quiet': 'Multiplayer — 5 players, main phase (no combat, empty stack)',
  'game-busy': 'Duel — both boards huge (40+ permanents each), opponent fully loaded',
  'game-5p-busy': 'Multiplayer — 5 players, every opponent fully loaded (all counters, big boards)',
  home: 'Home / connect',
  lobby: 'Lobby — tables, players and chat',
  'lobby-new': 'Lobby — New table dialog',
  'lobby-tournament': 'Lobby — New tournament dialog',
  'lobby-join': 'Lobby — Join dialog (password table)',
  'lobby-waiting': 'Lobby — waiting for players (owner + guest), test mode',
  tournament: 'Tournament panel — Swiss draft, round 2',
  draft: 'Draft — pack 2, pick 3 (needs the bridge for card data)',
  'deck-build': 'Deck editor — building a sealed deck (needs the bridge)',
  'deck-sideboard': 'Deck editor — sideboarding between games (needs the bridge)',
  'deck-free': 'Deck editor — building on your own, with the card search (needs the bridge)',
  'msg-notices': 'Messages — toasts (info, success, warning, error)',
  'msg-server': 'Messages — a server message',
  'msg-personal': 'Messages — a game message for you',
  'msg-error': 'Messages — a game error with its log',
  'msg-request': 'Messages — another player asks to see your hand',
  'msg-rollback': 'Messages — another player asks to roll back a turn',
  'msg-reconnect': 'Messages — connection lost, reconnect?',
  ...Object.fromEntries(Object.entries(HOST_FIXTURES).map(([key, { label }]) => [key, label])),
};

export function PreviewScreen({ screen }: { screen: string }) {
  const session = useMemo<PreviewSession | null>(() => {
    if (!/^(game|hand-|dlg-|msg-)/.test(screen)) return null;
    const many = /^game-(\d)p(-quiet|-busy)?$/.exec(screen);
    if (many) {
      const table = previewMultiplayer(Number(many[1]));
      return many[2] === '-quiet' ? quiet(table) : many[2] === '-busy' ? busy(quiet(table)) : table;
    }
    const s = previewGame();
    if (screen === 'game-busy') return busy(quiet(s));
    const opp = s.game!.players[1]!;
    if (screen === 'game-target') {
      const dragon = Object.values(opp.battlefield).find((p) => p.name === 'Shivan Dragon')!;
      const snap = Object.values(opp.battlefield).find((p) => p.name === 'Snapcaster Mage')!;
      return {
        ...s,
        showPlayable: false,
        targets: [
          dragon.id,
          snap.id,
          opp.playerId,
          ...Object.values(s.game!.players[0]!.battlefield)
            .filter((p) => p.cardTypes.includes('CREATURE'))
            .map((p) => p.id),
        ],
        options: {
          chosenTargets: [],
          targetZone: null,
          queryType: 'PICK_TARGET',
          secondMessage: 'Path to Exile',
        },
        feedback: { mode: 'CANCEL', message: 'Select target creature', messageId: 43 },
      };
    }
    if (screen === 'game-main') {
      return {
        ...s,
        game: { ...s.game!, step: 'PRECOMBAT_MAIN', phase: 'PRECOMBAT_MAIN', combat: [], stack: {} },
      };
    }
    if (screen === 'game-zone') {
      const names = [
        'Counterspell',
        'Brainstorm',
        'Mana Leak',
        'Lightning Bolt',
        'Shivan Dragon',
        'Island',
        'Snapcaster Mage',
        'Swords to Plowshares',
      ] as const;
      const cards = Array.from({ length: 14 }, (_, i) => fixtureCard(names[i % names.length]!));
      const big = { ...opp, graveyard: Object.fromEntries(cards.map((c) => [c.id, c])) };
      return { ...s, game: { ...s.game!, players: [s.game!.players[0]!, big] } };
    }
    if (screen === 'game-long') {
      return {
        ...s,
        game: { ...s.game!, step: 'PRECOMBAT_MAIN', phase: 'PRECOMBAT_MAIN', combat: [], stack: {} },
        feedback: {
          mode: 'QUESTION',
          message:
            'Search your library for up to two basic land cards, reveal them, put one onto the battlefield tapped and the other into your hand, then shuffle?',
          messageId: 47,
        },
        options: {},
      };
    }
    if (screen === 'game-opp') {
      return {
        ...s,
        game: {
          ...s.game!,
          step: 'UPKEEP',
          phase: 'BEGINNING',
          combat: [],
          stack: {},
          activePlayerId: opp.playerId,
          activePlayerName: opp.name,
          players: s.game!.players.map((p) => ({ ...p, isActive: p.playerId === opp.playerId })),
        },
      };
    }
    if (screen === 'game-stack') {
      const mine = Object.values(s.game!.players[0]!.battlefield);
      const theirs = Object.values(opp.battlefield);
      const find = (list: typeof mine, name: string) => list.find((p) => p.name === name)!;
      const angel = find(mine, 'Serra Angel');
      const goyf = find(mine, 'Tarmogoyf');
      const ability = (name: Parameters<typeof fixtureCard>[0], rule: string, targets: string[] = []) =>
        fixtureCard(name, {
          isAbility: true,
          mageObjectType: 'ABILITY_STACK' as never,
          rules: [rule],
          targets,
        });
      // bottom of the stack first
      const items = [
        fixtureCard('Lightning Bolt', { targets: [angel.id] }),
        ability(
          'Snapcaster Mage',
          'When {this} enters, target instant or sorcery card in your graveyard gains flashback until end of turn.',
        ),
        fixtureCard('Giant Growth', { targets: [angel.id] }),
        fixtureCard('Counterspell'),
        ability('Thragtusk', 'When {this} enters, you gain 5 life.'),
        fixtureCard('Brainstorm'),
        ability(
          'Jace, the Mind Sculptor',
          "+2: Look at the top card of target player's library. You may put that card on the bottom of that player's library.",
          [opp.playerId],
        ),
        fixtureCard('Path to Exile', { targets: [find(theirs, 'Shivan Dragon').id] }),
        fixtureCard('Mana Leak'),
        ability(
          'Craterhoof Behemoth',
          'When {this} enters, creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.',
        ),
        fixtureCard('Swords to Plowshares', { targets: [goyf.id] }),
        fixtureCard('Lightning Helix', { targets: [opp.playerId] }),
      ];
      return {
        ...s,
        game: { ...s.game!, stack: Object.fromEntries(items.map((c) => [c.id, c])) },
        feedback: { mode: 'SELECT', message: 'Play instants and activated abilities', messageId: 46 },
      };
    }
    if (screen === 'game-status') {
      const [me, other] = s.game!.players as [typeof opp, typeof opp];
      const loaded = {
        ...other,
        life: 4,
        wins: 1,
        priorityTimeLeftSecs: 95,
        counters: [
          { name: 'poison', count: 7 },
          { name: 'energy', count: 4 },
          { name: 'experience', count: 3 },
          { name: 'rad', count: 2 },
          { name: 'ticket', count: 5 },
          { name: 'acorn', count: 1 },
        ],
        monarch: true,
        initiative: true,
        designationNames: ["City's Blessing"],
        commandList: [fixtureCard('Shivan Dragon') as never],
        manaPool: { white: 0, blue: 2, black: 1, red: 3, green: 0, colorless: 1 },
      };
      const mine = {
        ...me,
        counters: [
          { name: 'energy', count: 6 },
          { name: 'experience', count: 2 },
        ],
        commandList: [fixtureCard('Craterhoof Behemoth') as never],
        manaPool: { white: 1, blue: 0, black: 0, red: 0, green: 3, colorless: 2 },
      };
      return { ...s, game: { ...s.game!, players: [mine, loaded] } };
    }
    if (screen.startsWith('hand-')) {
      const names = [
        'Lightning Bolt',
        'Giant Growth',
        'Path to Exile',
        'Wrath of God',
        'Thragtusk',
        'Craterhoof Behemoth',
        'Counterspell',
        'Brainstorm',
        'Forest',
        'Plains',
        'Swords to Plowshares',
        'Grizzly Bears',
      ] as const;
      if (screen === 'hand-empty')
        return { ...s, game: { ...s.game!, myHand: {}, canPlayObjects: { objects: {} } } };
      const picked =
        screen === 'hand-50'
          ? Array.from({ length: 50 }, (_, i) => names[i % names.length]!)
          : screen === 'hand-big'
            ? names
            : names.slice(0, 7);
      const cards = picked.map((n) => fixtureCard(n));
      const myHand = Object.fromEntries(cards.map((c) => [c.id, c]));
      if (screen === 'hand-big' || screen === 'hand-50') {
        const objects = Object.fromEntries(
          [1, 2, 8, 10].map((i) => [cards[i]!.id, playable()]).concat([[cards[4]!.id, playable(1)]]),
        );
        return { ...s, game: { ...s.game!, myHand, canPlayObjects: { objects } } };
      }
      if (screen === 'hand-choose') {
        return {
          ...s,
          game: { ...s.game!, myHand },
          showPlayable: false,
          targets: cards.map((c) => c.id),
          options: { chosenTargets: [cards[3]!.id], targetZone: 'HAND', queryType: 'PICK_TARGET' },
          feedback: { mode: 'CANCEL', message: 'Choose 2 cards to discard (1 of 2)', messageId: 45 },
        };
      }
      // hand-tabs: the opponent revealed their hand (SimpleCardView: set + number only)
      const revealed = [fixtureCard('Counterspell'), fixtureCard('Mana Leak'), fixtureCard('Shivan Dragon')];
      return {
        ...s,
        game: {
          ...s.game!,
          myHand,
          watchedHands: {
            Mizzix: Object.fromEntries(
              revealed.map((c) => [
                c.id,
                { id: c.id, expansionSetCode: c.expansionSetCode, cardNumber: c.cardNumber },
              ]),
            ) as never,
          },
        },
      };
    }
    if (screen.startsWith('dlg-')) {
      const quiet = { ...s, feedback: null, options: {}, targets: [] };
      const choice = (extra: Record<string, unknown>) =>
        ({
          chosenNormal: false,
          chosenSpecial: false,
          required: true,
          choice: '',
          choiceKey: '',
          choices: [],
          keyChoices: {},
          keyChoicesOrder: [],
          sortData: {},
          hintData: {},
          message: '',
          subMessage: '',
          searchEnabled: false,
          searchText: '',
          hintType: 'TEXT',
          specialEnabled: false,
          specialCanBeEmpty: false,
          specialText: '',
          specialHint: '',
          manaColorChoice: false,
          ...extra,
        }) as never;
      const byIds = (list: ReturnType<typeof fixtureCard>[]) =>
        Object.fromEntries(list.map((c) => [c.id, c]));
      switch (screen) {
        case 'dlg-color':
          return {
            ...quiet,
            dialog: {
              kind: 'choice',
              messageId: 50,
              choice: choice({
                message: 'Choose a color of mana to add',
                subMessage: 'Birds of Paradise',
                choices: ['White', 'Blue', 'Black', 'Red', 'Green'],
                manaColorChoice: true,
              }),
            },
          };
        case 'dlg-dungeon':
          return {
            ...quiet,
            dialog: {
              kind: 'choice',
              messageId: 52,
              choice: choice({
                message: 'Choose a dungeon to venture into',
                hintType: 'CARD_DUNGEON',
                choices: [
                  'Tomb of Annihilation',
                  'Lost Mine of Phandelver',
                  'Dungeon of the Mad Mage',
                  'Undercity',
                ],
              }),
            },
          };
        case 'dlg-type':
          return {
            ...quiet,
            dialog: {
              kind: 'choice',
              messageId: 51,
              choice: choice({
                message: 'Choose a creature type',
                subMessage: 'Cavern of Souls',
                searchEnabled: true,
                choices: [
                  'Advisor',
                  'Angel',
                  'Assassin',
                  'Avatar',
                  'Beast',
                  'Bird',
                  'Cat',
                  'Cleric',
                  'Construct',
                  'Demon',
                  'Dragon',
                  'Druid',
                  'Dwarf',
                  'Elemental',
                  'Elf',
                  'Faerie',
                  'Giant',
                  'Goblin',
                  'Horror',
                  'Human',
                  'Hydra',
                  'Knight',
                  'Merfolk',
                  'Minotaur',
                  'Ogre',
                  'Rogue',
                  'Shaman',
                  'Soldier',
                  'Sphinx',
                  'Spirit',
                  'Vampire',
                  'Warrior',
                  'Wizard',
                  'Zombie',
                ],
              }),
            },
          };
        case 'dlg-pile':
          return {
            ...quiet,
            dialog: {
              kind: 'pile',
              messageId: 52,
              message: 'Choose a pile to put into your hand (Fact or Fiction)',
              pile1: byIds([fixtureCard('Counterspell'), fixtureCard('Shivan Dragon')]),
              pile2: byIds([fixtureCard('Brainstorm'), fixtureCard('Island'), fixtureCard('Mana Leak')]),
            },
          };
        case 'dlg-amount':
          return {
            ...quiet,
            dialog: { kind: 'amount', messageId: 53, message: 'Announce the value for {X}', min: 0, max: 7 },
          };
        case 'dlg-multi':
          return {
            ...quiet,
            dialog: {
              kind: 'multiAmount',
              messageId: 54,
              messages: [
                { message: 'Snapcaster Mage', min: 0, max: 5, defaultValue: 2 },
                { message: 'Goblin Guide', min: 0, max: 5, defaultValue: 2 },
                { message: 'Shivan Dragon', min: 0, max: 5, defaultValue: 1 },
              ],
              min: 5,
              max: 5,
              options: { title: 'Divide 5 damage among any number of targets' },
            },
          };
        case 'dlg-cards': {
          const lands = byIds(
            (['Forest', 'Forest', 'Plains', 'Island', 'Mountain', 'Swamp', 'Forest', 'Plains'] as const).map(
              (n) => fixtureCard(n),
            ),
          );
          return {
            ...quiet,
            dialog: {
              kind: 'targetCards',
              messageId: 55,
              message: 'Search your library for a basic land card',
              required: true,
              cards: lands,
            },
            targets: Object.keys(lands),
          };
        }
      }
    }
    if (screen === 'game-choice') {
      return {
        ...s,
        dialog: {
          kind: 'ability',
          messageId: 44,
          message: 'Choose ability of Tarmogoyf',
          choices: [
            ['a1', '1. Cast Tarmogoyf'],
            ['a2', '2. {G}: Tarmogoyf gets +1/+1 until end of turn (Rancor bonus)'],
          ],
        },
      };
    }
    return s;
  }, [screen]);

  return <PreviewBody screen={screen} session={session} />;
}

/** the same table in a first main phase: no combat, nothing on the stack, so no arrows */
function quiet<S extends GameSession>(s: S): S {
  const game = s.game!;
  return {
    ...s,
    game: {
      ...game,
      phase: 'PRECOMBAT_MAIN',
      step: 'PRECOMBAT_MAIN',
      combat: [],
      stack: {},
      players: game.players.map((p) => ({
        ...p,
        battlefield: Object.fromEntries(
          Object.entries(p.battlefield).map(([id, c]) => [id, { ...c, attacking: false, blocking: false }]),
        ),
      })),
    },
    options: null,
    feedback: { mode: 'SELECT', message: 'Play spells and abilities', messageId: s.messageId },
  };
}

const BIG_BOARD: PrintingName[] = [
  'Birds of Paradise',
  'Llanowar Elves',
  'Elvish Mystic',
  'Grizzly Bears',
  'Goblin Guide',
  'Snapcaster Mage',
  'Tarmogoyf',
  'Serra Angel',
  'Shivan Dragon',
  'Baneslayer Angel',
  'Thragtusk',
  'Craterhoof Behemoth',
  'Sol Ring',
  'Jace, the Mind Sculptor',
  'Llanowar Wastes',
];
const BASICS: PrintingName[] = ['Forest', 'Island', 'Mountain', 'Plains', 'Swamp'];

/** stress case: you carry a few counters and the monarchy; every opponent carries every player counter, designations, floating mana and a ~40-permanent board */
function busy<S extends GameSession>(s: S): S {
  const game = s.game!;
  const designations = [
    { monarch: true },
    { initiative: true },
    { designationNames: ["City's Blessing"] },
    { monarch: false, initiative: false, designationNames: ['Ring-bearer'] },
  ];
  return {
    ...s,
    game: {
      ...game,
      players: game.players.map((p, i) => {
        const controlled = i === 0;
        const board = [
          ...BASICS.flatMap((land) => [
            ...Array.from({ length: 3 }, () => permanent(land, { controlled })),
            ...Array.from({ length: 2 }, () => permanent(land, { controlled, tapped: true })),
          ]),
          ...BIG_BOARD.map((name, n) => permanent(name, { controlled, tapped: n % 4 === 3 })),
          // a second wave of creatures (summoning sick) so the creature row alone overflows one line
          ...BIG_BOARD.slice(0, 12).map((name) => permanent(name, { controlled, summoningSickness: true })),
        ];
        if (i === 0)
          return {
            ...p,
            monarch: true,
            counters: [
              { name: 'poison', count: 3 },
              { name: 'energy', count: 5 },
              { name: 'experience', count: 2 },
            ],
            battlefield: Object.fromEntries(board.map((c) => [c.id, c])),
          };
        return {
          ...p,
          counters: [
            { name: 'poison', count: 7 },
            { name: 'energy', count: 12 },
            { name: 'experience', count: 3 },
            { name: 'rad', count: 4 },
            { name: 'ticket', count: 2 },
          ],
          ...designations[(i - 1) % designations.length],
          manaPool: { ...p.manaPool, green: 3, red: 1, colorless: 2 },
          battlefield: Object.fromEntries(board.map((c) => [c.id, c])),
        };
      }),
    },
  };
}

/** the end-of-game summary is app-level state; the previews set it from the table's players */
function usePreviewGameEnd(screen: string, session: PreviewSession | null) {
  useEffect(() => {
    if (!screen.startsWith('game-end') || !session?.game) return;
    const won = screen === 'game-end';
    const [me, opp] = session.game.players;
    const end = Date.now();
    useApp.getState().showGameEnd({
      view: {
        clientPlayer: me!,
        players: [
          { ...me!, life: won ? 14 : 0, wins: won ? 1 : 0 },
          { ...opp!, life: won ? 0 : 9, wins: won ? 0 : 2 },
        ],
        startTime: String(end - 23 * 60000),
        endTime: String(end),
        gameInfo: `You ${won ? 'won' : 'lost'} the game on turn 9.`,
        matchInfo: won ? 'You need one more win to win the match.' : `${opp!.name} won the match!`,
        additionalInfo: won ? '' : 'You run out of time. ',
        won,
        matchView: {
          tableId: 'preview',
          matchId: 'preview',
          matchName: 'Preview match',
          gameType: 'Two Player Duel',
          deckType: 'Constructed - Modern',
          games: [],
          result: '',
          players: '',
          startTime: String(end - (won ? 23 : 52) * 60000),
          endTime: '',
          replayAvailable: false,
          isTournament: false,
          rated: false,
        },
        wins: won ? 1 : 0,
        loses: won ? 0 : 2,
        winsNeeded: 2,
      },
      log: session.log,
    });
    return () => useApp.getState().closeGameEnd();
  }, [screen, session]);
}

/** app-level messages are store state too; the previews fill it over a quiet duel */
function usePreviewMessages(screen: string) {
  useEffect(() => {
    if (!screen.startsWith('msg-')) return;
    const app = useApp.getState();
    const request = {
      windowSizeRatio: 1,
      relatedUserId: '6a0c2f8e-1b7d-4c35-9a51-3f2e8d4b7c10',
      relatedUserName: 'Mizzix',
      matchId: '',
      tournamentId: '',
      gameId: 'preview',
      roomId: '',
      tableId: '',
      button3Text: '',
      button3Action: null as never,
    };
    switch (screen) {
      case 'msg-notices':
        app.notify({
          tone: 'info',
          title: 'You have disconnected and have a few minutes to reconnect',
          sticky: true,
        });
        app.notify({
          tone: 'success',
          title: 'Deck saved',
          body: 'Mono-Green Stompy, 60 cards.',
          sticky: true,
        });
        app.notify({ tone: 'warning', title: 'Your clock is under five minutes', sticky: true });
        app.notify({
          tone: 'danger',
          title: 'The server did not accept that action',
          body: 'Not your priority.',
          sticky: true,
        });
        break;
      case 'msg-server':
        app.showMessage(
          'Server message',
          'The server will restart in <b>10 minutes</b> for maintenance. Finish your games; tables in progress will be lost.',
        );
        break;
      case 'msg-personal':
        app.showMessage(
          'Game message',
          'Mizzix asks to see your hand. You can allow or ignore requests from the game menu.',
        );
        break;
      case 'msg-error':
        app.showMessage(
          'Game error',
          'java.lang.NullPointerException: Cannot invoke "mage.abilities.Ability.getSourceId()"\n  at mage.game.GameImpl.checkStateBasedActions(GameImpl.java:2418)\n  at mage.game.GameImpl.playPriority(GameImpl.java:1655)\n\nRecent log:\nTurn 7 · Archmage casts Rancor targeting Tarmogoyf\nTurn 7 · Mizzix casts Lightning Bolt targeting Serra Angel',
        );
        break;
      case 'msg-request':
        app.pushUserRequest({
          ...request,
          title: 'User request',
          message:
            'Allow user <b>Mizzix</b> for this match to see your hand cards?<br>(You can revoke this every time using related popup menu item of your battlefield.)',
          button1Text: 'Accept',
          button1Action: 'ADD_PERMISSION_TO_SEE_HAND_CARDS',
          button2Text: 'Reject',
          button2Action: null as never,
        });
        break;
      case 'msg-rollback':
        app.pushUserRequest({
          ...request,
          title: 'Request by Mizzix',
          message: 'Allow rollback to the start of the previous turn?',
          button1Text: 'Accept',
          button1Action: 'ADD_PERMISSION_TO_ROLLBACK_TURN',
          button2Text: 'Deny',
          button2Action: 'DENY_PERMISSION_TO_ROLLBACK_TURN',
        });
        break;
      case 'msg-reconnect':
        useApp.setState({ reconnectOffer: { keepMySessionActive: true }, serverLabel: 'XMage.de' });
        break;
    }
    return () =>
      useApp.setState({
        notices: [],
        messageDialogs: [],
        userRequests: [],
        reconnectOffer: null,
        serverLabel: null,
      });
  }, [screen]);
}

function PreviewBody({ screen, session }: { screen: string; session: PreviewSession | null }) {
  // the log lives beside the session in the store, as in a live game: put there before the table first shows
  const logged = useGames((s) => !session || s.logs[session.gameId] === session.log);
  useLayoutEffect(() => {
    if (session) useGames.setState((s) => ({ logs: { ...s.logs, [session.gameId]: session.log } }));
  }, [session]);
  usePreviewGameEnd(screen, session);
  usePreviewMessages(screen);
  if (screen === 'home') return <HomeScreen />;
  if (screen in HOST_FIXTURES) return <PreviewHost screen={screen} />;
  if (screen === 'lobby') return <PreviewLobby />;
  if (screen === 'lobby-new') return <PreviewLobby newTable />;
  if (screen === 'lobby-tournament') return <PreviewLobby newTournament />;
  if (screen === 'lobby-join') return <PreviewLobby join />;
  if (screen === 'lobby-waiting') return <PreviewLobby waiting />;
  if (screen === 'tournament') return <PreviewTournament />;
  if (screen === 'draft') return <PreviewDraft />;
  if (screen === 'deck-build') return <PreviewEditor mode="build" />;
  if (screen === 'deck-sideboard') return <PreviewEditor mode="sideboard" />;
  if (screen === 'deck-free') return <PreviewEditor mode="free" />;
  if (screen === 'permanents') return <PermanentSheet />;
  if (screen === 'prompts') return <PromptSheet />;
  if (session)
    return logged ? <GameTable session={session} onClose={() => (location.hash = '#/preview')} /> : null;
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-2 p-10">
      <h1 className="font-display text-2xl font-semibold text-fg">Archmage previews</h1>
      <p className="mb-4 text-sm text-fg-2">Screens rendered from fixture data; no server needed.</p>
      {Object.entries(SCREENS).map(([key, label]) => (
        <a
          key={key}
          href={`#/preview/${key}`}
          className="rounded-md bg-bg-2 px-4 py-3 text-sm text-fg hover:bg-bg-3"
        >
          {label}
        </a>
      ))}
    </div>
  );
}
