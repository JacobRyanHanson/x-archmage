/**
 * Test-mode quick start (TablesPanel.createTestGame, docs/spec/client-behavior.md §2.10): a Freeform Commander table
 * against AIs, everyone on the same deck, started at once. The deck is `test.dck` (here: in the deck library), else
 * five of each basic land.
 */
import { bridgeApi, cards, session } from '@/bridge/client';
import type { DeckCardLists, MatchOptions, PlayerType, TableView } from '@/bridge/types';
import { deckAt } from '@/features/decks/library';
import { useApp } from '@/state/app';
import { currentHost, usePrefs } from '@/state/prefs';

export const TEST_GAMES = [
  { label: '2 player', name: 'Test 2 player', gameType: 'Commander Free For All', ai: 'COMPUTER_MAD' },
  { label: '4 player', name: 'Test 4 player', gameType: 'Commander Free For All', ai: 'COMPUTER_MAD' },
  { label: 'MCTS', name: 'Test Monte Carlo AI', gameType: 'Two Player Duel', ai: 'COMPUTER_MONTE_CARLO' },
] as const satisfies { label: string; name: string; gameType: string; ai: PlayerType }[];

const BASICS = ['5 Swamp', '5 Forest', '5 Island', '5 Mountain', '5 Plains'].join('\n');

async function testDeck(): Promise<DeckCardLists> {
  const deck = await deckAt('test.dck');
  if (deck.cards?.length) return deck;
  return (await cards<{ deck: DeckCardLists }>('importDeck', 'test.txt', BASICS)).deck;
}

export async function createTestGame(roomId: string, game: (typeof TEST_GAMES)[number]): Promise<void> {
  try {
    const deck = await testDeck();
    const players = game.name.includes('2') || game.name.includes('Monte Carlo') ? 2 : 4;
    const multiPlayer = players > 2;
    const prefs = usePrefs.getState();
    const host = currentHost(prefs);
    const base = await bridgeApi<MatchOptions>('newMatchOptions', game.name, game.gameType, multiPlayer);
    const options: MatchOptions = {
      ...base,
      playerTypes: ['HUMAN', ...Array.from({ length: players - 1 }, () => game.ai)],
      deckType: 'Variant Magic - Freeform Commander',
      attackOption: 'MULTIPLE',
      range: 'ONE',
      winsNeeded: 2,
      matchTimeLimit: 'NONE',
      matchBufferTime: 'NONE',
      freeMulligans: 2,
      skillLevel: 'CASUAL',
      rollbackTurnsAllowed: true,
      quitRatio: 100,
      minimumRating: 0,
      bannedUsers: prefs.ignoreList[host] ?? [],
      spectatorsAllowed: true,
    };
    const table = await session<TableView | null>('createTable', roomId, options);
    if (!table) return;
    const join = (name: string, type: PlayerType) =>
      session('joinTable', roomId, table.tableId, name, type, 1, deck, '');
    await join('Human', 'HUMAN');
    await join(`Computer${multiPlayer ? ' 2' : ''}`, game.ai);
    for (let i = 2; i < players; i++) await join(`Computer ${i + 1}`, game.ai);
    await session('startMatch', roomId, table.tableId);
  } catch (e) {
    useApp.getState().showMessage('Error', e instanceof Error ? e.message : 'Error loading deck.');
  }
}
