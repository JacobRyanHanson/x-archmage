/**
 * Fixture-driven previews of key screens. Game actions in a preview go nowhere (no game on the server).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GameTable } from '@/features/game/GameScreen';
import { HomeScreen } from '@/features/home/HomeScreen';
import { PreviewLobby } from './lobbyFixtures';
import { PreviewDraft } from './draftFixtures';
import { PreviewEditor } from './editorFixtures';
import { PreviewTournament } from './tournamentFixtures';
import { HOST_FIXTURES } from './hostFixtureData';
import { PreviewHost } from './hostFixtures';
import { useApp } from '@/state/app';
import { usePrefs } from '@/state/prefs';
import { handShownNote, showUserMessage, useGames, type GameSession, type NoteType } from '@/state/games';
import { PermanentSheet } from './PermanentSheet';
import { PromptSheet } from './PromptSheet';
import { ErrorBoundary } from '@/features/shell/ErrorBoundary';
import { MatchTour, MatchTourIndex, TourConfirm, TourCrash } from './MatchTour';
import { usePreviewPopups } from './tourStops';
import {
  CAVERN_ANY,
  CAVERN_COLORLESS,
  CAVERN_ID,
  LAND_PICK,
  previewAnswer,
  TAP_PREFIX,
  usePreviewWalk,
} from './walks';
import { setPreviewSink } from '@/features/game/actions';
import { PopupWall } from './PopupWall';
import { CHOOSE_OPTION_CANCEL_ID, CHOOSE_OPTION_DONE_ID } from '@/features/game/model';
import { useRemember, type Rule } from '@/features/game/remember';
import {
  byId,
  fixtureCard,
  logName,
  permanent,
  playable,
  previewGame,
  previewMultiplayer,
  type PreviewSession,
} from './fixtures';
import { PRINTINGS, type PrintingName } from './printings';
import { UPDATE_FIXTURES } from './updateFixtureData';
import { PreviewUpdate } from './updateFixtures';
import type { PermanentView, PlayerView, UserRequestMessage } from '@/bridge/types';
import { Button } from '@/components/ui/primitives';
import { useTable } from '@/features/game/table-store';

const logIdName = (p: PermanentView) => logName(p, true);

/**
 * An attacker's combat damage among its blockers, worded as CombatGroup.assignDamageToBlockers does: a row per
 * blocker with its P/T, each starting at what is lethal to it in turn, the rest on the first.
 */
function combatSplit(attacker: PermanentView, blockers: PermanentView[], messageId: number) {
  const damage = Number(attacker.power);
  let left = damage;
  const messages = blockers.map((b) => {
    const lethal = Math.max(0, Number(b.toughness) - (b.damage ?? 0));
    const given = Math.min(left, lethal);
    left -= given;
    return {
      message: `${logIdName(b)}, P/T: ${b.power}/${b.toughness}`,
      min: 0,
      max: damage,
      defaultValue: given,
    };
  });
  messages[0]!.defaultValue += left;
  return {
    kind: 'multiAmount' as const,
    messageId,
    messages,
    min: damage,
    max: damage,
    options: {
      title: 'Assign combat damage',
      header: `Assign combat damage among creatures blocking ${logIdName(attacker)}, P/T: ${attacker.power}/${attacker.toughness}`,
    },
  };
}
/**
 * A spell's damage or +1/+1 counters divided among the targets chosen for it, worded as HumanPlayer.chooseTargetAmount
 * asks: a creature by its log name and P/T, a player by name and life; each at least 1 (MultiAmountType DAMAGE, P1P1).
 */
function targetSplit(
  targets: (PermanentView | PlayerView)[],
  total: number,
  kind: 'damage' | 'counters',
  messageId: number,
) {
  const row = (t: PermanentView | PlayerView) =>
    'playerId' in t && !('cardTypes' in t)
      ? `${t.name}, life: ${t.life}`
      : `${logIdName(t as PermanentView)}, P/T: ${(t as PermanentView).power}/${(t as PermanentView).toughness}`;
  return {
    kind: 'multiAmount' as const,
    messageId,
    messages: targets.map((t) => ({ message: row(t), min: 1, max: total, defaultValue: 1 })),
    min: total,
    max: total,
    options:
      kind === 'damage'
        ? { title: 'Assign damage', header: 'Assign damage among targets' }
        : { title: 'Add +1/+1 counters', header: 'Distribute +1/+1 counters among creatures' },
  };
}
const creaturesOf = (p: { battlefield: Record<string, PermanentView> }) =>
  Object.values(p.battlefield).filter((c) => c.cardTypes.includes('CREATURE'));

const SCREENS: Record<string, string> = {
  game: 'Game table — combat, stack, playable hand',
  'game-target': 'Game table — choosing a target',
  'game-choice': 'Game table — ability picker',
  'game-main': 'Phase bar — your first main phase',
  'game-opp': "Phase bar — opponent's upkeep",
  'game-long': 'Prompt — a long question over the hand',
  'game-tap': 'Game table — tap your lands (click them), then Undo',
  'game-stacks': 'Game table — identical permanents stacked, tapped copies sideways in their stack',
  'pop-modes-off': "Modal spell — a mode that can't be chosen now, dimmed; Done greyed out",
  'game-zone': "Zone window — a fourteen-card graveyard (click Mizzix's graveyard)",
  'game-stack': 'Stack — twelve spells and abilities',
  'game-status': 'Game table — every player status at once',
  'game-left': 'Game table — a player who has left (free-for-all)',
  'game-remembered': 'Game table — remembered answers, one very long (Game menu → Remembered answers)',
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
  'game-end-ffa': 'End of game — free-for-all, you conceded (the game goes on)',
  'game-3p': 'Multiplayer — 3 players',
  'game-5p': 'Multiplayer — 5 players',
  'game-3p-quiet': 'Multiplayer — 3 players, main phase (no combat, empty stack)',
  'game-5p-quiet': 'Multiplayer — 5 players, main phase (no combat, empty stack)',
  'game-busy': 'Duel — both boards huge (40+ permanents each), opponent fully loaded',
  'game-5p-busy': 'Multiplayer — 5 players, every opponent fully loaded (all counters, big boards)',
  'game-3p-crowded': 'Multiplayer — 3 players, everyone with every counter and designation',
  'game-5p-crowded': 'Multiplayer — 5 players, everyone with every counter and designation',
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
  'msg-hand-shown': 'Messages — another player lets you see their hand (Notifications)',
  'game-start': 'Game table — just begun: the empty stack, log, chat and notifications',
  'msg-notifications': 'Messages — every kind of notification, sent when you click (interactive)',
  'msg-rollback': 'Messages — another player asks to roll back a turn',
  'msg-reconnect': 'Messages — connection lost, reconnect?',
  ...Object.fromEntries(Object.entries(HOST_FIXTURES).map(([key, { label }]) => [key, label])),
  ...Object.fromEntries(Object.entries(UPDATE_FIXTURES).map(([key, { label }]) => [key, label])),
};

/**
 * An opponent's wide board for the stacking stop: Elf tokens (two tapped), Bears (one damaged, on its own), token Sol
 * Rings and lands some of each tapped: every identical set one stack, its tapped copies lying in it.
 */
function stacksBoard(): PermanentView[] {
  const many = (
    name: Parameters<typeof permanent>[0],
    n: number,
    extra: (i: number) => Partial<PermanentView> = () => ({}),
  ) => Array.from({ length: n }, (_, i) => permanent(name, extra(i)));
  return [
    ...many('Llanowar Elves', 6, (i) => ({ isToken: true, tapped: i >= 4 })),
    ...many('Grizzly Bears', 3, (i) => ({ damage: i === 2 ? 1 : 0 })),
    // wide P/T beside a token stack's ×N: 10/10 tokens, and a 5/5 token given -2/-2 with 1 damage marked
    ...many('Craterhoof Behemoth', 2, () => ({ isToken: true, power: '10', toughness: '10' })),
    permanent('Shivan Dragon', { isToken: true, power: '3', toughness: '3', damage: 1 }),
    // counters and damage together: P/T, then the counters over it, then the damage over them
    permanent('Serra Angel', {
      power: '6',
      toughness: '6',
      damage: 2,
      counters: [{ name: '+1/+1', count: 2, description: '' }] as never,
    }),
    // every keyword, all gained (the printed Bears has none), read from the permanent's current rules: tags down
    // both edges and chips inside; hexproof, protection and ward in the corner, one chip each for hexproof and for
    // protection in wedges of their colours, ward with its cost
    permanent('Grizzly Bears', {
      rules: [
        'Flying, menace, trample, reach',
        'Double strike, deathtouch, lifelink, vigilance',
        'Hexproof from blue',
        'Ward {2}',
        'Protection from red and from green',
        'Hexproof from black',
        'Indestructible',
        'Defender',
      ],
    }),
    ...many('Sol Ring', 3, (i) => ({ isToken: true, tapped: i === 0 })),
    ...many('Mountain', 5, (i) => ({ tapped: i >= 3 })),
    ...many('Swamp', 3, (i) => ({ tapped: i === 0 })),
    ...many('Forest', 2, () => ({ tapped: true })),
  ];
}

export function PreviewScreen({ screen }: { screen: string }) {
  // a walk-through (walks.ts) starts again whenever its stop is opened
  const walked = usePreviewWalk((w) => (w.screen === screen ? w : null));
  useLayoutEffect(() => usePreviewWalk.setState({ screen, step: 0, picks: [] }), [screen]);
  const step = walked?.step ?? 0;
  const picks = walked?.picks;
  const session = useMemo<PreviewSession | null>(() => {
    if (!/^(game|hand-|dlg-|msg-|pop-)/.test(screen)) return null;
    if (screen === 'game-left') {
      // a free-for-all one player has left: their plate fades and says so on the portrait
      const table = quiet(previewMultiplayer(4));
      const players = table.game!.players.map((p, i) => (i === 2 ? { ...p, hasLeft: true } : p));
      return { ...table, game: { ...table.game!, players } };
    }
    const many = /^game-(\d)p(-quiet|-busy|-crowded)?$/.exec(screen);
    if (many) {
      const table = previewMultiplayer(Number(many[1]));
      if (many[2] === '-crowded') return crowded(busy(quiet(table)));
      return many[2] === '-quiet' ? quiet(table) : many[2] === '-busy' ? busy(quiet(table)) : table;
    }
    const s = previewGame();
    if (screen === 'game-busy') return busy(quiet(s));
    // a game just begun: nothing on the stack, in the log, in the chat or waiting in the notifications
    if (screen === 'game-start') return { ...quiet(s), log: [] };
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
      const big = { ...opp, graveyard: byId(cards) };
      return { ...s, game: { ...s.game!, players: [s.game!.players[0]!, big] } };
    }
    if (screen === 'game-tap' || screen === 'game-stacks') {
      // your lands, untapped in stacks: a click taps one for its mana (it turns in its stack), and Undo (Ctrl+Z)
      // puts them all back; the stacking stop gives the opponent a wide board of identical permanents
      const me = s.game!.players[0]!;
      // and a token of yours (its token icon on it)
      const keep = [
        ...Object.values(me.battlefield).filter((p) => !p.cardTypes.includes('LAND')),
        permanent('Grizzly Bears', { isToken: true, id: `${TAP_PREFIX}token` } as never),
      ];
      const names = [
        'Forest',
        'Forest',
        'Forest',
        'Forest',
        'Island',
        'Island',
        'Island',
        'Mountain',
        'Mountain',
      ] as const;
      const tapped = (i: number) => (picks ?? []).includes(`${TAP_PREFIX}${i}`);
      const lands = names.map((name, i) =>
        permanent(name, { id: `${TAP_PREFIX}${i}`, tapped: tapped(i) } as never),
      );
      const made = (land: (typeof names)[number]) => names.filter((n, i) => n === land && tapped(i)).length;
      const manaPool = { ...me.manaPool, green: made('Forest'), blue: made('Island'), red: made('Mountain') };
      return {
        ...s,
        game: {
          ...s.game!,
          step: 'PRECOMBAT_MAIN',
          phase: 'PRECOMBAT_MAIN',
          combat: [],
          stack: {},
          players: [
            // Undo shows once a mana ability is used (the server's stored bookmark), and goes with it
            {
              ...me,
              battlefield: byId([...keep, ...lands]),
              manaPool,
              statesSavedSize: picks?.length ? 1 : 0,
            },
            ...s
              .game!.players.slice(1)
              .map((p, i) =>
                screen === 'game-stacks' && i === 0 ? { ...p, battlefield: byId(stacksBoard()) } : p,
              ),
          ],
        },
      } as PreviewSession;
    }
    if (screen === 'game-long') {
      const main = {
        ...s,
        game: { ...s.game!, step: 'PRECOMBAT_MAIN', phase: 'PRECOMBAT_MAIN', combat: [], stack: {} },
      } as PreviewSession;
      return landSearchWalk(main, step, picks ?? []);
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
        game: { ...s.game!, stack: byId(items) },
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
      const myHand = byId(cards);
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
    const calm = quiet(s);
    if (/^(dlg|pop)-/.test(screen)) {
      const noPrompt = { ...s, feedback: null, options: {}, targets: [] };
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
      /** the ability picker: numbered rows get ids of their own; [id, text] rows keep the server's fixed ids */
      const ability = (messageId: number, message: string, rows: (string | [string, string])[]) => ({
        ...noPrompt,
        dialog: {
          kind: 'ability' as const,
          messageId,
          message,
          choices: rows.map((r, i): [string, string] => (typeof r === 'string' ? [`choice-${i}`, r] : r)),
        },
      });
      switch (screen) {
        case 'dlg-color':
          return {
            ...noPrompt,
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
            ...noPrompt,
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
          return cavernWalk(calm, step, picks ?? []);
        case 'dlg-pile':
          return {
            ...noPrompt,
            dialog: {
              kind: 'pile',
              messageId: 52,
              message: 'Choose a pile to put into your hand (Fact or Fiction)',
              pile1: byId([fixtureCard('Counterspell'), fixtureCard('Shivan Dragon')]),
              pile2: byId([fixtureCard('Brainstorm'), fixtureCard('Island'), fixtureCard('Mana Leak')]),
            },
          };
        case 'dlg-amount':
          return {
            ...noPrompt,
            dialog: { kind: 'amount', messageId: 53, message: 'Announce the value for {X}', min: 0, max: 7 },
          };
        case 'dlg-multi': {
          // five damage divided among the three targets chosen for it: two creatures and their controller
          const them = s.game!.players[1]!;
          const [snap, , goblin] = creaturesOf(them);
          return { ...noPrompt, dialog: targetSplit([snap!, goblin!, them], 5, 'damage', 54) };
        }
        case 'pop-combat-damage': {
          // Tarmogoyf blocked by three of Mizzix's creatures
          const [me, them] = s.game!.players;
          const goyf = creaturesOf(me!).find((c) => c.name === 'Tarmogoyf')!;
          return { ...noPrompt, dialog: combatSplit(goyf, creaturesOf(them!), 90) };
        }
        // ---- the match popup tour (tourStops.ts): texts as the server words them
        case 'pop-starting': {
          const [me, other] = s.game!.players;
          return {
            ...calm,
            game: { ...calm.game!, turn: 1 },
            showPlayable: false,
            targets: [me!.playerId, other!.playerId],
            options: { chosenTargets: [], queryType: 'PICK_TARGET' },
            feedback: { mode: 'INFORM', message: 'Select starting player', messageId: 60, required: true },
          };
        }
        case 'pop-mulligan':
          return {
            ...calm,
            game: { ...calm.game!, turn: 1 },
            showPlayable: false,
            // the labels ride with the question (Feedback.options), as the server sends them
            feedback: {
              mode: 'QUESTION',
              message: 'Mulligan down to 6 cards?',
              messageId: 61,
              options: { 'UI.left.btn.text': 'Mulligan', 'UI.right.btn.text': 'Keep' },
            },
          };
        case 'pop-vote':
          return {
            ...calm,
            feedback: {
              mode: 'QUESTION',
              message: 'Vote, step 1 of 1',
              messageId: 62,
              options: { 'UI.left.btn.text': 'Time', 'UI.right.btn.text': 'Money' },
            },
          };
        case 'pop-paymana':
          return {
            ...calm,
            game: { ...calm.game!, stack: byId([fixtureCard('Shivan Dragon')]) },
            feedback: { mode: 'CANCEL', message: 'Pay {4}{R}{R}', messageId: 63 },
          };
        case 'pop-adventure':
          return ability(64, 'Choose ability to cast<br>Bonecrusher Giant', [
            '1. Cast Bonecrusher Giant',
            "2. Cast Stomp: Damage can't be prevented this turn. Stomp deals 2 damage to any target.",
          ]);
        case 'pop-mdfc':
          return ability(65, 'Choose ability to cast<br>Valki, God of Lies', [
            '1. Cast Valki, God of Lies',
            '2. Cast Tibalt, Cosmic Impostor',
          ]);
        case 'pop-split':
          return ability(66, 'Choose ability to cast<br>Fire // Ice', [
            '1. Cast Fire: Fire deals 2 damage divided as you choose among one or two targets.',
            '2. Cast Ice: Tap target permanent. Draw a card.',
            '3. Cast fused Fire // Ice',
          ]);
        case 'pop-altcost':
          return ability(67, 'Choose ability to cast<br>Force of Will', [
            '1. Cast Force of Will',
            "2. Cast Force of Will: You may pay 1 life and exile a blue card from your hand rather than pay this spell's mana cost.",
          ]);
        case 'pop-modes':
          return ability(68, "Choose mode (selected 1 of 2, min 2)<br>Kolaghan's Command", [
            // mode 2 is chosen already (usePreviewPopups): the server leaves it out
            '1. Return target creature card from your graveyard to your hand',
            '3. Destroy target artifact',
            "4. Kolaghan's Command deals 2 damage to any target",
            [CHOOSE_OPTION_CANCEL_ID, 'Cancel'],
          ]);
        case 'pop-modes-done':
          return ability(69, 'Choose mode (selected 1 of 3, min 1)<br>Collective Brutality', [
            '2. Target creature an opponent controls gets -2/-2 until end of turn',
            '3. Target opponent loses 2 life and you gain 2 life',
            [CHOOSE_OPTION_DONE_ID, 'Done'],
            [CHOOSE_OPTION_CANCEL_ID, 'Cancel'],
          ]);
        case 'pop-modes-off': {
          // no artifact on the table: "Destroy target artifact" (mode 3) has no target, so the server leaves it out
          // (the others keep their numbers); the card on the stack lists it, so it shows dimmed in its place
          const command = fixtureCard("Kolaghan's Command");
          return {
            ...ability(80, `Choose mode (selected 0 of 2, min 2)<br>${logName(command)}`, [
              '1. Return target creature card from your graveyard to your hand',
              '2. Target player discards a card',
              "4. Kolaghan's Command deals 2 damage to any target",
              [CHOOSE_OPTION_CANCEL_ID, 'Cancel'],
            ]),
            game: { ...noPrompt.game!, stack: byId([command]) },
          };
        }
        case 'pop-modes-repeat':
          return ability(79, 'Choose mode (selected 2 of 3, min 3)<br>Mystic Confluence', [
            '1. Counter target spell unless its controller pays {3}',
            "2. Return target creature to its owner's hand",
            '3. (selected 2x) Draw a card',
            [CHOOSE_OPTION_CANCEL_ID, 'Cancel'],
          ]);
        case 'pop-landtype':
          return {
            ...noPrompt,
            dialog: {
              kind: 'choice',
              messageId: 70,
              choice: choice({
                message: 'Choose a basic land type',
                subMessage: 'Convincing Mirage',
                choices: ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'],
              }),
            },
          };
        case 'pop-cardname':
          return {
            ...noPrompt,
            dialog: {
              kind: 'choice',
              messageId: 71,
              choice: choice({
                message: 'Choose a nonland card name',
                subMessage: 'Pithing Needle',
                searchEnabled: true,
                hintType: 'CARD',
                choices: (Object.keys(PRINTINGS) as PrintingName[]).filter(
                  (n) => !PRINTINGS[n].types.includes('LAND' as never),
                ),
              }),
            },
          };
        case 'pop-replacement': {
          const mine = Object.values(s.game!.players[0]!.battlefield);
          const goyf = mine.find((p) => p.name === 'Tarmogoyf')!;
          const angel = mine.find((p) => p.name === 'Serra Angel')!;
          return {
            ...noPrompt,
            dialog: {
              kind: 'choice',
              messageId: 72,
              choice: choice({
                message: 'Choose replacement effect to resolve first',
                keyChoices: {
                  r1: 'Tarmogoyf: If damage would be dealt to it, prevent 2 of that damage',
                  r2: 'Serra Angel: If it would die, exile it instead',
                },
                keyChoicesOrder: ['r1', 'r2'],
                hintData: { r1: ['GAME_OBJECT', goyf.id], r2: ['GAME_OBJECT', angel.id] },
                specialEnabled: true,
                specialText: 'Remember answer',
                specialHint:
                  'Choose same answer next time (you can reset saved answers by battlefield popup menu)',
              }),
            },
          };
        }
        case 'pop-manasplit':
          return {
            ...noPrompt,
            dialog: {
              kind: 'multiAmount',
              messageId: 73,
              messages: ['W', 'U', 'B', 'R', 'G'].map((message, i) => ({
                message,
                min: 0,
                max: 3,
                defaultValue: i === 4 ? 3 : 0,
              })),
              min: 3,
              max: 3,
              options: { title: 'Add mana', header: 'Distribute mana among colors' },
            },
          };
        case 'pop-counters':
          // six +1/+1 counters distributed among the four creatures chosen for them
          return {
            ...noPrompt,
            dialog: targetSplit(creaturesOf(s.game!.players[0]!).slice(0, 4), 6, 'counters', 74),
          };
        case 'pop-cards-optional': {
          const top = byId(
            (['Counterspell', 'Lightning Bolt', 'Forest', 'Thragtusk', 'Brainstorm'] as const).map((n) =>
              fixtureCard(n),
            ),
          );
          const ids = Object.keys(top);
          return {
            ...noPrompt,
            dialog: {
              kind: 'targetCards',
              messageId: 75,
              message: 'Choose up to two cards to put into your hand',
              required: false,
              cards: top,
            },
            targets: ids,
            options: { possibleTargets: ids, chosenTargets: [ids[3]], queryType: 'PICK_TARGET' },
            feedback: {
              mode: 'CANCEL',
              message: 'Choose up to two cards to put into your hand',
              messageId: 75,
              required: false,
            },
          };
        }
        case 'pop-trigger-order': {
          const trigger = (name: PrintingName, rule: string) => {
            const source = fixtureCard(name);
            return fixtureCard(name, { isAbility: true, rules: [rule], sourceCard: source } as never);
          };
          const abilities = byId([
            trigger('Thragtusk', 'When {this} enters, you gain 5 life.'),
            trigger(
              'Snapcaster Mage',
              'When {this} enters, target instant or sorcery card in your graveyard gains flashback until end of turn.',
            ),
            trigger(
              'Craterhoof Behemoth',
              'When {this} enters, creatures you control gain trample and get +X/+X until end of turn, where X is the number of creatures you control.',
            ),
          ]);
          const ids = Object.keys(abilities);
          return {
            ...noPrompt,
            dialog: {
              kind: 'targetCards',
              messageId: 76,
              message: 'Pick triggered ability (goes to the stack first)',
              required: true,
              cards: abilities,
            },
            targets: ids,
            options: { possibleTargets: ids, chosenTargets: [], queryType: 'PICK_ABILITY' },
            feedback: {
              mode: 'INFORM',
              message: 'Pick triggered ability (goes to the stack first)',
              messageId: 76,
              required: true,
            },
          };
        }
        // ---- the hard cases: long and many options, optional answers, wide ranges
        case 'pop-ability-long':
          return ability(80, 'Choose ability to activate<br>Jace, the Mind Sculptor', [
            "1. +2: Look at the top card of target player's library. You may put that card on the bottom of that player's library.",
            '2. 0: Draw three cards, then put two cards from your hand on top of your library in any order.',
            "3. −1: Return target creature to its owner's hand.",
            '4. −12: Exile all cards from target player’s library, then that player shuffles their hand into their library.',
          ]);
        case 'pop-ability-many':
          return ability(81, 'Choose spell or ability to play', [
            '1. Llanowar Elves: {T}: Add {G}.',
            '2. Elvish Mystic: {T}: Add {G}.',
            '3. Birds of Paradise: {T}: Add one mana of any color.',
            '4. Llanowar Wastes: {T}: Add {C}.',
            '5. Llanowar Wastes: {T}: Add {B} or {G}. Llanowar Wastes deals 1 damage to you.',
            '6. Sol Ring: {T}: Add {C}{C}.',
            '7. Mycoid Maze: {T}: Add {C}.',
            '8. Cast Giant Growth',
            '9. Cast Twists and Turns',
            'Cast Rancor',
          ]);
        case 'pop-choice-optional':
          return {
            ...noPrompt,
            dialog: {
              kind: 'choice',
              messageId: 82,
              choice: choice({
                message: 'Choose a color',
                subMessage: 'Utopia Sprawl (you may leave it unchosen)',
                choices: ['White', 'Blue', 'Black', 'Red', 'Green'],
                manaColorChoice: true,
                required: false,
              }),
            },
          };
        case 'pop-choice-nine':
          return {
            ...noPrompt,
            dialog: {
              kind: 'choice',
              messageId: 83,
              choice: choice({
                message: 'Choose a card type',
                subMessage: 'Dead // Gone',
                choices: [
                  'Artifact',
                  'Battle',
                  'Creature',
                  'Enchantment',
                  'Instant',
                  'Kindred',
                  'Land',
                  'Planeswalker',
                  'Sorcery',
                ],
              }),
            },
          };
        case 'pop-choice-thirteen':
          return {
            ...noPrompt,
            dialog: {
              kind: 'choice',
              messageId: 84,
              choice: choice({
                message: 'Choose a planeswalker type',
                choices: [
                  'Ajani',
                  'Chandra',
                  'Elspeth',
                  'Garruk',
                  'Gideon',
                  'Jace',
                  'Karn',
                  'Liliana',
                  'Nissa',
                  'Sorin',
                  'Teferi',
                  'Ugin',
                  'Vraska',
                ],
              }),
            },
          };
        case 'pop-opponent':
          return {
            ...noPrompt,
            dialog: {
              kind: 'choice',
              messageId: 85,
              choice: choice({
                message: 'Choose an opponent',
                subMessage: 'Grief',
                keyChoices: { p2: 'Mizzix', p3: 'Lyra', p4: 'Urza the Lord High Artificer of Tolaria West' },
                keyChoicesOrder: ['p2', 'p3', 'p4'],
              }),
            },
          };
        case 'pop-amount-any':
          return {
            ...noPrompt,
            dialog: {
              kind: 'amount',
              messageId: 86,
              message: 'Announce the value for {X}<br>Stroke of Genius',
              min: 0,
              max: 2147483647,
            },
          };
        case 'pop-amount-range':
          return {
            ...noPrompt,
            dialog: { kind: 'amount', messageId: 87, message: 'How much life to pay?', min: 1, max: 20 },
          };
        case 'pop-multi-many': {
          // seven damage divided among two opponents and their creatures: each player, then theirs
          const table = previewMultiplayer(3);
          const [, ...them] = table.game!.players;
          return {
            ...table,
            feedback: null,
            options: {},
            targets: [],
            dialog: targetSplit(
              them.flatMap((p) => [p, ...creaturesOf(p).slice(0, 2)]),
              7,
              'damage',
              88,
            ),
          };
        }
        case 'pop-pile-uneven':
          return {
            ...noPrompt,
            dialog: {
              kind: 'pile',
              messageId: 89,
              message: 'Choose a pile to put into your hand (Fact or Fiction)',
              pile1: byId(
                (['Counterspell', 'Shivan Dragon', 'Brainstorm', 'Island', 'Mana Leak'] as const).map((n) =>
                  fixtureCard(n),
                ),
              ),
              pile2: {},
            },
          };
        case 'pop-cards-many': {
          const names = Object.keys(PRINTINGS) as PrintingName[];
          const library = byId(names.slice(0, 24).map((n) => fixtureCard(n)));
          const ids = Object.keys(library);
          return {
            ...noPrompt,
            dialog: {
              kind: 'targetCards',
              messageId: 90,
              message: 'Search your library for a card',
              required: true,
              cards: library,
            },
            targets: ids,
            options: { possibleTargets: ids, chosenTargets: [], queryType: 'PICK_TARGET' },
            feedback: {
              mode: 'INFORM',
              message: 'Search your library for a card',
              messageId: 90,
              required: true,
            },
          };
        }
        case 'pop-graveyard': {
          const names = [
            'Counterspell',
            'Brainstorm',
            'Mana Leak',
            'Lightning Bolt',
            'Snapcaster Mage',
          ] as const;
          const cards = Array.from({ length: 9 }, (_, i) => fixtureCard(names[i % names.length]!));
          const big = { ...opp, graveyard: byId(cards) };
          return { ...calm, game: { ...calm.game!, players: [calm.game!.players[0]!, big] } };
        }
        case 'pop-revealed':
          return {
            ...calm,
            game: {
              ...calm.game!,
              revealed: [
                {
                  name: 'Thoughtseize',
                  cards: byId(
                    (['Counterspell', 'Mana Leak', 'Shivan Dragon', 'Island'] as const).map((n) =>
                      fixtureCard(n),
                    ),
                  ),
                },
              ],
            },
          };
        case 'pop-topcard': {
          // the library chip opens it: the server sends the top card only while it's revealed to all
          const [me, ...rest] = calm.game!.players;
          const revealed = { ...me!, topCard: fixtureCard('Shivan Dragon') };
          return { ...calm, game: { ...calm.game!, players: [revealed, ...rest] } };
        }
        case 'pop-looked': {
          const seen = (['Brainstorm', 'Lightning Bolt', 'Forest'] as const).map((n) => fixtureCard(n));
          return {
            ...calm,
            game: {
              ...calm.game!,
              lookedAt: [
                {
                  name: 'Jace, the Mind Sculptor',
                  cards: Object.fromEntries(
                    seen.map((c) => [
                      c.id,
                      { id: c.id, expansionSetCode: c.expansionSetCode, cardNumber: c.cardNumber },
                    ]),
                  ) as never,
                },
              ],
            },
          };
        }
        default:
          if (screen.startsWith('pop-')) return calm;
          break;
        case 'dlg-cards': {
          const lands = byId(
            (['Forest', 'Forest', 'Plains', 'Island', 'Mountain', 'Swamp', 'Forest', 'Plains'] as const).map(
              (n) => fixtureCard(n),
            ),
          );
          return {
            ...noPrompt,
            dialog: {
              kind: 'targetCards',
              messageId: 55,
              message: 'Search your library for a basic land card',
              required: true,
              cards: lands,
            },
            targets: Object.keys(lands),
            // GAME_TARGET with cards: the prompt asks the same, the cards come in the dialog (the side panel's card tab)
            options: { possibleTargets: Object.keys(lands), chosenTargets: [], queryType: 'PICK_TARGET' },
            feedback: {
              mode: 'INFORM',
              message: 'Search your library for a basic land card',
              messageId: 55,
              required: true,
            },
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
          // the card named as the game log names it, so it shows on hover
          message: `Choose ability of ${logIdName(
            Object.values(s.game!.players[0]!.battlefield).find((p) => p.name === 'Tarmogoyf')!,
          )}`,
          choices: [
            ['a1', '1. Cast Tarmogoyf'],
            ['a2', '2. {G}: Tarmogoyf gets +1/+1 until end of turn (Rancor bonus)'],
          ],
        },
      };
    }
    return s;
  }, [screen, step, picks]);

  // made once per change: the body's effects go by the session
  const shown = useMemo(() => withTappedLands(session, picks), [session, picks]);
  return <PreviewBody screen={screen} session={shown} />;
}

const LAND_MANA: Record<string, keyof NonNullable<PlayerView['manaPool']>> = {
  Plains: 'white',
  Island: 'blue',
  Swamp: 'black',
  Mountain: 'red',
  Forest: 'green',
};

/** your permanents in the order the board reads them (a land's place among them, for LAND_PICK) */
const yours = (session: PreviewSession | null) => {
  const me = session?.game?.players.find((p) => p.playerId === session.playerId);
  return { me, permanents: me ? Object.values(me.battlefield) : [] };
};

/** the lands of yours clicked on a stop without a walk of its own: tapped, their mana in your pool, Undo offered */
function withTappedLands(session: PreviewSession | null, picks: string[] | undefined): PreviewSession | null {
  const places = new Set(
    (picks ?? []).filter((p) => p.startsWith(LAND_PICK)).map((p) => Number(p.slice(LAND_PICK.length))),
  );
  const { me, permanents } = yours(session);
  if (!places.size || !session?.game || !me) return session;
  const manaPool = { ...me.manaPool };
  const battlefield = permanents.map((p, i) => {
    if (!places.has(i)) return p;
    const color = LAND_MANA[p.name];
    if (color) manaPool[color] = (manaPool[color] ?? 0) + 1;
    return { ...p, tapped: true };
  });
  const player = { ...me, battlefield: byId(battlefield), manaPool, statesSavedSize: 1 };
  return {
    ...session,
    game: { ...session.game, players: session.game.players.map((p) => (p === me ? player : p)) },
  };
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
            battlefield: byId(board),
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
          battlefield: byId(board),
        };
      }),
    },
  };
}

/** every counter and designation a player can carry in XMage, on every player at once */
function crowded<S extends GameSession>(s: S): S {
  const game = s.game!;
  return {
    ...s,
    game: {
      ...game,
      players: game.players.map((p) => ({
        ...p,
        monarch: true,
        initiative: true,
        designationNames: ["City's Blessing", 'Speed', 'Enduring Story'],
        counters: [
          { name: 'poison', count: 7 },
          { name: 'energy', count: 12 },
          { name: 'experience', count: 3 },
          { name: 'rad', count: 4 },
          { name: 'ticket', count: 2 },
        ],
      })),
    },
  };
}

/** the end-of-game summary is app-level state; the previews set it from the table's players */
function usePreviewGameEnd(screen: string, session: PreviewSession | null) {
  useEffect(() => {
    const matchWon = screen === 'pop-end-match';
    if ((!screen.startsWith('game-end') && !matchWon) || !session?.game) return;
    const ffa = screen === 'game-end-ffa';
    const won = screen !== 'game-end-lost' && !ffa;
    const [me, opp] = session.game.players;
    const end = Date.now();
    // a four-player free-for-all, two games in: two players on a win each
    const others = ffa
      ? [
          { ...opp!, life: 31, wins: 1 },
          { ...opp!, playerId: 'preview-p3', name: 'Computer 3', life: 18, wins: 1 },
          { ...opp!, playerId: 'preview-p4', name: 'Computer 4', life: 7, wins: 0 },
        ]
      : [{ ...opp!, life: won ? 0 : 9, wins: won ? 0 : 2 }];
    useApp.getState().showGameEnd({
      view: {
        clientPlayer: me!,
        players: [{ ...me!, life: ffa ? 20 : won ? 14 : 0, wins: matchWon ? 2 : won ? 1 : 0 }, ...others],
        startTime: String(end - 23 * 60000),
        endTime: String(end),
        gameInfo: ffa ? 'You conceded on turn 9.' : `You ${won ? 'won' : 'lost'} the game on turn 9.`,
        matchInfo: ffa
          ? ''
          : matchWon
            ? 'You won the match!'
            : won
              ? 'You need one more win to win the match.'
              : `${opp!.name} won the match!`,
        additionalInfo: won || ffa ? '' : 'You run out of time. ',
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
        wins: matchWon ? 2 : won ? 1 : 0,
        loses: won ? 0 : 2,
        winsNeeded: 2,
      },
      log: session.log,
    });
    return () => useApp.getState().closeGameEnd();
  }, [screen, session]);
}

/** another player's request, from Mizzix at the preview table (answered in its notifications) */
const PREVIEW_REQUEST = {
  windowSizeRatio: 1,
  relatedUserId: '6a0c2f8e-1b7d-4c35-9a51-3f2e8d4b7c10',
  relatedUserName: 'Mizzix',
  matchId: '',
  tournamentId: '',
  gameId: 'preview-game',
  roomId: '',
  tableId: '',
  button3Text: '',
  button3Action: null as never,
};

/** USER_REQUEST_DIALOG's two requests, as GameSessionPlayer words them */
const handRequest = (name: string, id: string): UserRequestMessage => ({
  ...PREVIEW_REQUEST,
  relatedUserId: id,
  relatedUserName: name,
  title: 'User request',
  message: `Allow user <b>${name}</b> for this match to see your hand cards?<br>(You can revoke this every time using related popup menu item of your battlefield.)`,
  button1Text: 'Accept',
  button1Action: 'ADD_PERMISSION_TO_SEE_HAND_CARDS',
  button2Text: 'Reject',
  button2Action: null as never,
});
const rollbackRequest = (name: string, id: string): UserRequestMessage => ({
  ...PREVIEW_REQUEST,
  relatedUserId: id,
  relatedUserName: name,
  title: `Request by ${name}`,
  message: 'Allow rollback to the start of the previous turn?',
  button1Text: 'Accept',
  button1Action: 'ADD_PERMISSION_TO_ROLLBACK_TURN',
  button2Text: 'Deny',
  button2Action: 'DENY_PERMISSION_TO_ROLLBACK_TURN',
});

/** the players the senders take turns at being, so each request is a new one */
const SENDERS = [
  ['Mizzix', '6a0c2f8e-1b7d-4c35-9a51-3f2e8d4b7c10'],
  ['Lyra', '0b8f4c1e-6a2d-4e9f-8c37-5d1a2b3c4e5f'],
  ['Urza', '9d3e7a5b-2c4f-4b8a-9e61-7f0a1b2c3d4e'],
] as const;

/**
 * The interactive notifications preview: a button for each kind of notification a game can bring, each sent the way
 * the real one comes (a request through the request queue, an answer from the server through showUserMessage, a note
 * through the log), into the bell tab, which shows.
 */
function NotificationSender({ gameId }: { gameId: string }) {
  const [n, setN] = useState(0);
  useLayoutEffect(() => {
    useTable.setState({ sideTab: 'alerts' });
    usePrefs.getState().set('sidePanelCollapsed', false);
    return () => useApp.setState({ userRequests: [] });
  }, []);
  const sender = SENDERS[n % SENDERS.length]!;
  const send = (go: (name: string, id: string) => void) => {
    go(sender[0], sender[1]);
    setN((x) => x + 1);
  };
  const turn = useGames.getState().games[gameId]?.game?.turn ?? 7;
  const note = (type: NoteType, message: string) =>
    useGames.getState().appendNote(gameId, type, message, turn);
  const kinds: [string, string, () => void][] = [
    [
      'Asks to see your hand',
      'A request: Accept or Reject',
      () => send((name, id) => useApp.getState().pushUserRequest(handRequest(name, id))),
    ],
    [
      'Asks to roll back a turn',
      'A request: Accept or Deny',
      () => send((name, id) => useApp.getState().pushUserRequest(rollbackRequest(name, id))),
    ],
    [
      'Lets you see their hand',
      'Your request was accepted',
      () => send((name) => note('PERSONAL', handShownNote(name))),
    ],
    [
      'Won’t take hand requests',
      'Your request was refused',
      () =>
        send((name) =>
          showUserMessage(
            'Request to show hand cards',
            `Player ${name} does not allow to request to show hand cards!`,
          ),
        ),
    ],
    [
      'You can already see it',
      'You asked for a hand you can see',
      () =>
        send((name) =>
          showUserMessage(
            'Request to show hand cards',
            `You can see already the hand cards of player ${name}!`,
          ),
        ),
    ],
    [
      'A game message for you',
      'Only you see it (informPlayer)',
      () => note('PERSONAL', 'The random card from your hand shown to Mizzix is Lightning Bolt'),
    ],
    [
      'A server message',
      'To everyone on the server',
      () =>
        note(
          'SERVER',
          'The server will restart in <b>10 minutes</b> for maintenance. Finish your games; tables in progress will be lost.',
        ),
    ],
  ];
  return (
    <div className="fixed bottom-24 left-4 z-30 flex w-64 flex-col gap-1 rounded-xl bg-bg-2/95 p-3 shadow-pop ring-1 ring-line-strong backdrop-blur">
      <span className="px-1 pb-1 text-[11px] font-semibold tracking-[0.12em] text-fg-muted uppercase">
        Send a notification
      </span>
      {kinds.map(([label, hint, go]) => (
        <button
          key={label}
          type="button"
          onClick={go}
          className="flex cursor-pointer flex-col rounded-md px-2 py-1.5 text-left hover:bg-white/6"
        >
          <span className="text-sm text-fg">{label}</span>
          <span className="text-xs text-fg-muted">{hint}</span>
        </button>
      ))}
      <Button
        size="sm"
        variant="ghost"
        className="mt-1"
        onClick={() => {
          useApp.setState((a) => ({ userRequests: a.userRequests.filter((r) => r.gameId !== gameId) }));
          for (const e of useGames.getState().logs[gameId] ?? [])
            if ((e.type === 'PERSONAL' || e.type === 'SERVER') && !e.closed)
              useGames.getState().closeNote(gameId, e.id);
        }}
      >
        Clear all
      </Button>
    </div>
  );
}

/** app-level messages are store state too; the previews fill it over a quiet duel */
function usePreviewMessages(screen: string) {
  useEffect(() => {
    if (!screen.startsWith('msg-')) return;
    const app = useApp.getState();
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
      case 'msg-error':
        app.showMessage(
          'Game error',
          'java.lang.NullPointerException: Cannot invoke "mage.abilities.Ability.getSourceId()"\n  at mage.game.GameImpl.checkStateBasedActions(GameImpl.java:2418)\n  at mage.game.GameImpl.playPriority(GameImpl.java:1655)\n\nRecent log:\nTurn 7 · Archmage casts Rancor targeting Tarmogoyf\nTurn 7 · Mizzix casts Lightning Bolt targeting Serra Angel',
        );
        break;
      case 'msg-request':
        app.pushUserRequest(handRequest('Mizzix', PREVIEW_REQUEST.relatedUserId));
        break;
      case 'msg-rollback':
        app.pushUserRequest(rollbackRequest('Mizzix', PREVIEW_REQUEST.relatedUserId));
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

const PREVIEW_NOTES: Record<string, [NoteType, string, number?]> = {
  // one the server sends only you (game.informPlayer, as Urza's Bauble's reveal)
  'msg-personal': ['PERSONAL', 'The random card from your hand shown to Mizzix is Lightning Bolt', 7],
  // Archmage: another player accepted your request to see their hand
  'msg-hand-shown': ['PERSONAL', handShownNote('Mizzix'), 7],
  'msg-server': [
    'SERVER',
    'The server will restart in <b>10 minutes</b> for maintenance. Finish your games; tables in progress will be lost.',
  ],
};

/** remembered answers to list in the game menu: short ones, one switched off, and one very long question and answer */
function usePreviewRemembered(screen: string, session: PreviewSession | null) {
  useLayoutEffect(() => {
    if (screen !== 'game-remembered' || !session) return;
    const gameId = session.gameId;
    const rule = (key: string, kind: Rule['kind'], question: string, about: string | null, label: string) =>
      ({ key, kind, question, about, method: 'sendPlayerString', value: null, text: null, label }) as Rule;
    useRemember.setState((r) => ({
      rules: {
        ...r.rules,
        [gameId]: [
          rule('a', 'ability', 'Use the triggered ability of {this}?', 'Anafenza, the Foremost', 'Yes'),
          rule('b', 'choice', 'Pay {2}?', 'Smothering Tithe', 'No'),
          rule(
            'c',
            'choice',
            'At the beginning of your upkeep, choose one that hasn’t been chosen this game: each opponent sacrifices ' +
              'a nonland permanent of their choice with the greatest mana value among permanents they control; or ' +
              'return up to two target creature cards with total mana value 6 or less from your graveyard to the ' +
              'battlefield tapped; or exile the top five cards of your library and you may play them until your next turn',
            'The Archmage’s Unbelievably Long-Named Legendary Saga of Endless Upkeep Decisions',
            'Return up to two target creature cards with total mana value 6 or less from your graveyard to the ' +
              'battlefield tapped, and they gain haste until end of turn',
          ),
          rule('d', 'ability', 'Pay {1}?', 'Rhystic Study', 'Don’t pay'),
          rule('e', 'triggerOrder', 'Order on the stack', 'Soul Warden', 'Soul Warden first'),
        ],
      },
    }));
    return () => useRemember.setState((r) => ({ rules: { ...r.rules, [gameId]: [] } }));
  }, [screen, session]);
}

function PreviewBody({ screen, session }: { screen: string; session: PreviewSession | null }) {
  // the log lives beside the session in the store, as in a live game: put there before the table first shows. Only
  // the first time: a walk-through's next step (a new log) updates it in place, and the table stays mounted
  const logged = useGames((s) => !session || s.logs[session.gameId] !== undefined);
  useLayoutEffect(() => {
    if (!session) return;
    useGames.setState((s) => ({ logs: { ...s.logs, [session.gameId]: session.log } }));
    // a message for you alone, or the server's: a line in the log, arriving once the table is up (so its tab counts
    // it until it is opened)
    const note = PREVIEW_NOTES[screen];
    if (!note) return;
    const later = window.setTimeout(() => useGames.getState().appendNote(session.gameId, ...note), 600);
    return () => window.clearTimeout(later);
  }, [session, screen]);
  usePreviewGameEnd(screen, session);
  usePreviewMessages(screen);
  usePreviewPopups(screen, session);
  usePreviewRemembered(screen, session);
  // nothing in a preview goes to the server: answers move a walk-through on, where the stop has one (walks.ts)
  const latest = useRef(session);
  useEffect(() => {
    latest.current = session;
  });
  useEffect(() => {
    // where a clicked untapped land of yours is among your permanents, for a stop without a walk of its own
    const placeOf = (id: string) =>
      yours(latest.current).permanents.findIndex(
        (p) => p.id === id && !p.tapped && p.cardTypes.includes('LAND'),
      );
    setPreviewSink((method, args) => previewAnswer(screen, method, args, placeOf));
    return () => setPreviewSink(null);
  }, [screen]);
  return (
    <>
      {/* a page that fails (as the crash stop does on purpose) shows the error in its place; the tour stays */}
      <ErrorBoundary key={screen}>
        <PreviewPage screen={screen} session={session} logged={logged} />
      </ErrorBoundary>
      <MatchTour screen={screen} />
    </>
  );
}

function PreviewPage({
  screen,
  session,
  logged,
}: {
  screen: string;
  session: PreviewSession | null;
  logged: boolean;
}) {
  if (screen === 'match') return <MatchTourIndex />;
  if (screen === 'popups') return <PopupWall />;
  if (screen === 'pop-crash') return <TourCrash />;
  if (screen === 'home') return <HomeScreen />;
  if (screen in HOST_FIXTURES) return <PreviewHost screen={screen} />;
  if (screen in UPDATE_FIXTURES) return <PreviewUpdate screen={screen} />;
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
    return logged ? (
      <>
        <GameTable session={session} onClose={() => (location.hash = '#/preview')} />
        {screen === 'msg-notifications' ? <NotificationSender gameId={session.gameId} /> : null}
        {screen === 'pop-concede' || screen === 'pop-concede-match' ? <TourConfirm screen={screen} /> : null}
      </>
    ) : null;
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-2 p-10">
      <h1 className="font-display text-2xl font-semibold text-fg">Archmage previews</h1>
      <p className="mb-4 text-sm text-fg-2">Screens rendered from fixture data; no server needed.</p>
      <a
        href="#/preview/match"
        className="mb-2 rounded-md bg-accent/15 px-4 py-3 text-sm font-medium text-accent ring-1 ring-accent/40 hover:bg-accent/25"
      >
        Every choice, popup and message in a match, one after another
      </a>
      <a
        href="#/preview/popups"
        className="mb-2 rounded-md bg-accent/15 px-4 py-3 text-sm font-medium text-accent ring-1 ring-accent/40 hover:bg-accent/25"
      >
        Every choice, popup and message in a match, all on one page
      </a>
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

const CREATURE_TYPES = [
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
];

/**
 * Cavern of Souls, played (walks.ts): choose a creature type; then the Cavern names it on the battlefield; click it,
 * choose its mana ability and a colour, and the mana sits in your pool. Texts as the server words them.
 */
function cavernWalk(base: PreviewSession, step: number, picks: string[]): PreviewSession {
  const choice = {
    chosenNormal: false,
    chosenSpecial: false,
    required: true,
    choice: '',
    choiceKey: '',
    keyChoices: {},
    keyChoicesOrder: [],
    sortData: {},
    hintData: {},
    subMessage: '',
    searchEnabled: false,
    searchText: '',
    hintType: 'TEXT',
    specialEnabled: false,
    specialCanBeEmpty: false,
    specialText: '',
    specialHint: '',
    manaColorChoice: false,
  };
  const calm = { ...base, options: {}, targets: [] };
  if (step === 0)
    return {
      ...calm,
      dialog: {
        kind: 'choice',
        messageId: 51,
        choice: {
          ...choice,
          message: 'Choose a creature type',
          subMessage: 'Cavern of Souls',
          searchEnabled: true,
          choices: CREATURE_TYPES,
        } as never,
      },
    };
  const type = picks[0]!;
  const colour = picks[1];
  const game = calm.game!;
  const [me, ...others] = game.players;
  const rules = [...PRINTINGS['Cavern of Souls'].rules, `Chosen type: ${type}`];
  const cavern = permanent('Cavern of Souls', { id: CAVERN_ID, rules, tapped: step === 4 } as never);
  const pool = { ...me!.manaPool };
  if (colour) pool[colour.toLowerCase() as keyof typeof pool] += 1;
  const log = (id: number, message: string) => ({
    id,
    time: '21:15',
    turnInfo: 'T7',
    username: null,
    message,
    type: 'GAME' as const,
    color: null,
    actor: null,
  });
  const played: PreviewSession = {
    ...calm,
    game: {
      ...game,
      players: [
        { ...me!, battlefield: { ...me!.battlefield, [CAVERN_ID]: cavern }, manaPool: pool },
        ...others,
      ],
      canPlayObjects: {
        objects: { ...game.canPlayObjects?.objects, ...(step === 4 ? {} : { [CAVERN_ID]: playable() }) },
      },
    },
    log: [
      ...base.log,
      log(901, 'Archmage plays Cavern of Souls'),
      log(902, `Cavern of Souls: Archmage has chosen ${type}`),
    ],
  };
  if (step === 2)
    return {
      ...played,
      dialog: {
        kind: 'ability',
        messageId: 52,
        message: 'Choose spell or ability to play<br>Cavern of Souls',
        choices: [
          [CAVERN_COLORLESS, '1. {T}: Add {C}.'],
          [
            CAVERN_ANY,
            "2. {T}: Add one mana of any color. Spend this mana only to cast a creature spell of the chosen type, and that spell can't be countered.",
          ],
        ],
      },
    };
  if (step === 3)
    return {
      ...played,
      dialog: {
        kind: 'choice',
        messageId: 53,
        choice: {
          ...choice,
          message: 'Choose color',
          choices: ['White', 'Blue', 'Black', 'Red', 'Green'],
          manaColorChoice: true,
        } as never,
      },
    };
  return { ...played, messageId: 54 + step };
}

/** cards keyed by their ids, as the server sends a zone */

/** the library the land search (stop "game-long") looks through: ids that stay put while you pick */
const SEARCH_LIBRARY = (
  [
    'Thragtusk',
    'Forest',
    'Counterspell',
    'Island',
    'Lightning Bolt',
    'Forest',
    'Craterhoof Behemoth',
    'Mountain',
    'Brainstorm',
    'Plains',
    'Shivan Dragon',
    'Swamp',
    'Snapcaster Mage',
    'Forest',
  ] as const
).map((name, i) => fixtureCard(name, { id: `walk-library-${i}` }));

/**
 * The land search walk-through (walks.landSearch): the question, your library with the basic lands to pick, the two
 * found revealed with the one for the battlefield to pick, then one land tapped in play and the other in hand.
 */
function landSearchWalk(base: PreviewSession, step: number, picks: string[]): PreviewSession {
  const calm = { ...base, options: {}, targets: [] };
  if (step === 0)
    return {
      ...calm,
      feedback: {
        mode: 'QUESTION',
        message:
          'Search your library for up to two basic land cards, reveal them, put one onto the battlefield tapped and the other into your hand, then shuffle?',
        messageId: 47,
      },
    };
  const found = SEARCH_LIBRARY.filter((c) => picks.slice(0, 2).includes(c.id));
  if (step === 1) {
    const library = byId(SEARCH_LIBRARY);
    const basics = SEARCH_LIBRARY.filter((c) => (BASICS as string[]).includes(c.name)).map((c) => c.id);
    const message = `Search your library for up to two basic land cards (${picks.length} of 2)`;
    // a new message each pick, as the server sends the choice again with what's chosen so far
    const messageId = 70 + picks.length;
    return {
      ...calm,
      dialog: { kind: 'targetCards', messageId, message, required: false, cards: library },
      targets: basics,
      options: { possibleTargets: basics, chosenTargets: picks, queryType: 'PICK_TARGET' },
      feedback: {
        mode: 'CANCEL',
        message,
        messageId,
        required: false,
        options: picks.length ? { 'UI.right.btn.text': 'Done' } : {},
      },
    };
  }
  const revealed = { name: 'Cultivate', cards: byId(found) };
  if (step === 2) {
    const ids = found.map((c) => c.id);
    const message = 'Choose a card to put onto the battlefield tapped';
    return {
      ...calm,
      game: { ...calm.game!, revealed: [revealed] },
      dialog: { kind: 'targetCards', messageId: 75, message, required: true, cards: byId(found) },
      targets: ids,
      options: { possibleTargets: ids, chosenTargets: [], queryType: 'PICK_TARGET' },
      feedback: { mode: 'INFORM', message, messageId: 75, required: true },
    };
  }
  const game = calm.game!;
  const [me, ...others] = game.players;
  const log = (id: number, message: string) => ({
    id,
    time: '21:16',
    turnInfo: 'T7',
    username: null,
    message,
    type: 'GAME' as const,
    color: null,
    actor: null,
  });
  if (step === 4 || !found.length)
    return {
      ...calm,
      messageId: 79,
      log: [
        ...base.log,
        log(911, 'Archmage searches their library and finds nothing'),
        log(912, 'Archmage shuffles their library'),
      ],
    } as PreviewSession;
  const played = found.find((c) => c.id === picks[2]) ?? found[0]!;
  const kept = found.find((c) => c !== played);
  const land = permanent(played.name as PrintingName, { id: played.id, tapped: true } as never);
  return {
    ...calm,
    messageId: 78,
    game: {
      ...game,
      revealed: [revealed],
      myHand: kept ? { ...game.myHand, [kept.id]: kept } : game.myHand,
      players: [
        {
          ...me!,
          battlefield: { ...me!.battlefield, [land.id]: land },
          libraryCount: me!.libraryCount - found.length,
          handCount: me!.handCount + (kept ? 1 : 0),
        },
        ...others,
      ],
    },
    log: [
      ...base.log,
      log(911, `Archmage reveals ${found.map((c) => c.name).join(' and ')}`),
      log(912, `Archmage puts ${played.name} onto the battlefield tapped`),
      ...(kept ? [log(913, `Archmage puts ${kept.name} into their hand`)] : []),
      log(914, 'Archmage shuffles their library'),
    ],
  } as PreviewSession;
}
