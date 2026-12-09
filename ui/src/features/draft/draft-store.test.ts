import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DraftPickView, DraftView, SimpleCardView } from '@/bridge/types';
import { colorIdentity, sortIntoPiles, type SortableCard } from '@/components/mtg/cardSort';
import { useApp } from '@/state/app';
import { usePrefs } from '@/state/prefs';
import {
  closeDraft,
  dropDrafts,
  hideCard,
  loadBooster,
  onDraftCallback,
  openDraft,
  pickCard,
  showHidden,
  updateDraft,
  useDrafts,
} from './draft-store';
import { draftLogHeader, draftLogName, draftLogPick, logOnBooster, logSetCode } from './draftLog';
import { fitBooster } from './fitBooster';
import { timeLeft } from '@/lib/time';

const calls: unknown[][] = [];
let handlers: Record<string, (...args: unknown[]) => unknown> = {};
vi.mock('@/bridge/client', () => ({
  session: vi.fn(async (method: string, ...args: unknown[]) => {
    calls.push([method, ...args]);
    return handlers[method]?.(...args) ?? null;
  }),
  bridgeApi: vi.fn(async (method: string, ...args: unknown[]) => {
    calls.push([method, ...args]);
    return null;
  }),
}));
vi.mock('@/state/catalog', () => ({
  useCatalog: { getState: () => ({ load: async () => undefined }) },
  lookupPrinting: (set: string, number: string) => ({ name: `${set}-${number}` }),
}));

const card = (n: string): SimpleCardView =>
  ({ id: `id-${n}`, expansionSetCode: 'BLB', cardNumber: n }) as SimpleCardView;
const cards = (...ns: string[]) => Object.fromEntries(ns.map((n) => [`id-${n}`, card(n)]));
const view = (pack: number, pick: number): DraftView => ({
  setNames: ['Bloomburrow', 'Bloomburrow', 'Bloomburrow'],
  setCodes: ['BLB', 'BLB', 'BLB'],
  boosterNum: pack,
  cardNum: pick,
  isCube: false,
  players: ['A', 'B'],
});
const pickView = (booster: string[], picks: string[], timeout = 60): DraftPickView => ({
  booster: cards(...booster),
  picks: cards(...picks),
  picking: true,
  timeout,
  pickSuggests: [],
});
const draft = () => useDrafts.getState().drafts.D1!;
const methods = () => calls.map((c) => c[0]);
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

beforeEach(async () => {
  calls.length = 0;
  handlers = { joinDraft: () => true };
  usePrefs.setState({ draftLogAutoSave: false });
  useApp.setState({ route: { screen: 'draft', draftId: 'D1' } });
  await openDraft('T1', 'D1');
  calls.length = 0;
});
afterEach(() => dropDrafts());

describe('draft store', () => {
  it('joins on open and closes on a refused join', async () => {
    dropDrafts();
    handlers.joinDraft = () => false;
    await openDraft('T1', 'D1');
    expect(methods()).toContain('joinDraft');
    expect(useDrafts.getState().drafts.D1).toBeUndefined();
    expect(useApp.getState().route).toEqual({ screen: 'lobby' });
  });

  it('shows a booster, confirms it and starts the countdown and click protection', () => {
    loadBooster('D1', view(1, 1), pickView(['1', '2', '3'], []), 1000);
    expect(draft().booster.map((c) => c.cardNumber)).toEqual(['1', '2', '3']);
    expect(draft().message).toBe('Pick a card');
    expect(methods()).toEqual(['setBoosterLoaded']);
    expect(draft()).toMatchObject({
      timeout: 60,
      timeoutAt: 1000,
      protectedUntil: 2500,
      lastPack: 1,
      lastPick: 1,
    });
  });

  it('drops a re-sent or older booster', () => {
    loadBooster('D1', view(1, 2), pickView(['1', '2'], ['9']), 0);
    calls.length = 0;
    loadBooster('D1', view(1, 2), pickView(['5', '6'], ['9']), 10);
    loadBooster('D1', view(1, 1), pickView(['5', '6', '7'], []), 10);
    expect(draft().booster.map((c) => c.cardNumber)).toEqual(['1', '2']);
    expect(calls).toEqual([]);
  });

  it('an empty booster (before the deal) does not move the outdated mark', () => {
    loadBooster('D1', view(1, 1), pickView([], []), 0);
    expect(draft()).toMatchObject({ lastPack: 0, lastPick: 0, message: 'Pick a card' });
    expect(methods()).not.toContain('setBoosterLoaded');
    loadBooster('D1', view(1, 1), pickView(['1'], []), 0);
    expect(draft().booster).toHaveLength(1);
  });

  it('a message for the same pick may only shorten the countdown', () => {
    // an empty booster does not move the outdated mark, so the same pick can come again
    loadBooster('D1', view(1, 1), pickView([], [], 60), 0);
    loadBooster('D1', view(1, 1), pickView([], [], 75), 5000);
    expect(draft()).toMatchObject({ timeout: 60, timeoutAt: 0 });
    loadBooster('D1', view(1, 1), pickView(['1', '2'], [], 40), 10_000);
    expect(draft()).toMatchObject({ timeout: 40, timeoutAt: 10_000 });
    // once shown, a re-send of that pick is dropped outright
    loadBooster('D1', view(1, 1), pickView(['1', '2'], [], 5), 12_000);
    expect(draft()).toMatchObject({ timeout: 40, timeoutAt: 10_000 });
    // a new pick restarts it, longer or not
    loadBooster('D1', view(1, 2), pickView(['3'], ['1'], 55), 20_000);
    expect(draft()).toMatchObject({ timeout: 55, timeoutAt: 20_000, timeoutPickNo: 2 });
  });

  it('counts down whole seconds and stops at zero; no limit is zero', () => {
    expect(timeLeft({ timeout: 60, timeoutAt: 0 }, 1999)).toBe(59);
    expect(timeLeft({ timeout: 60, timeoutAt: 0 }, 90_000)).toBe(0);
    expect(timeLeft({ timeout: 0, timeoutAt: 0 }, 5000)).toBe(0);
  });

  it('picks with the hidden cards, then waits; double clicks during the protection only mark', async () => {
    loadBooster('D1', view(1, 2), pickView(['1', '2'], ['9', '8']), 0);
    hideCard('D1', 'id-9');
    expect(draft().shown).toEqual(['id-8']);
    expect(await pickCard('D1', 'id-1', 1000)).toBe(false);
    expect(calls.at(-1)).toEqual(['sendCardMark', 'D1', 'id-1']);
    expect(draft().marked).toBe('id-1');

    handlers.sendCardPick = () => pickView([], ['9', '8', '1']);
    expect(await pickCard('D1', 'id-1', 2000)).toBe(true);
    expect(calls.at(-1)).toEqual(['sendCardPick', 'D1', 'id-1', ['id-9']]);
    expect(draft()).toMatchObject({ booster: [], message: 'Waiting for other players', marked: null });
    // the hidden card stays hidden; the new pick shows
    expect(draft().shown).toEqual(['id-8', 'id-1']);
  });

  it('a refused pick changes nothing', async () => {
    loadBooster('D1', view(1, 1), pickView(['1', '2'], []), 0);
    handlers.sendCardPick = () => null;
    expect(await pickCard('D1', 'id-1', 5000)).toBe(false);
    expect(draft().booster).toHaveLength(2);
  });

  it('shows the hidden cards again', () => {
    loadBooster('D1', view(1, 3), pickView(['1'], ['7', '8']), 0);
    hideCard('D1', 'id-7');
    hideCard('D1', 'id-8');
    showHidden('D1');
    expect(draft()).toMatchObject({ hidden: [], shown: ['id-7', 'id-8'] });
  });

  it('DRAFT_UPDATE sets the pack and pick; DRAFT_OVER closes and leaves the screen', () => {
    onDraftCallback('DRAFT_UPDATE', 'D1', { draftView: view(2, 5), draftPickView: null });
    expect(draft()).toMatchObject({ packNo: 2, pickNo: 5 });
    onDraftCallback('DRAFT_OVER', 'D1', null);
    expect(useDrafts.getState().drafts.D1).toBeUndefined();
    expect(calls.at(-1)).toEqual(['closeDraft', 'D1']);
    expect(useApp.getState().route).toEqual({ screen: 'lobby' });
  });

  it('ignores callbacks for a draft that is not open', () => {
    closeDraft('D1');
    onDraftCallback('DRAFT_PICK', 'D1', { draftView: view(1, 1), draftPickView: pickView(['1'], []) });
    expect(useDrafts.getState().drafts.D1).toBeUndefined();
  });

  it('writes the log: header once, then each pick when the next booster comes', async () => {
    dropDrafts();
    usePrefs.setState({ draftLogAutoSave: true });
    await openDraft('T1', 'D1');
    updateDraft('D1', view(1, 1));
    updateDraft('D1', view(1, 1));
    loadBooster('D1', view(1, 1), pickView(['1', '2'], []), 0);
    loadBooster('D1', view(1, 2), pickView(['3'], ['2']), 0);
    await flush();
    const writes = calls.filter((c) => c[0] === 'appendGameLog');
    expect(writes[0]![2]).toBe('');
    expect(writes[0]![3]).toBe(true);
    expect(writes[1]![2]).toMatch(/^Event #: D1\nTime: {4}.+\nPlayers:\n {4}A\n {4}B\n\n$/);
    expect(writes[2]![2]).toBe(
      '------ BLB ------\n\nPack 1 pick 1:\n    BLB-1\n--> BLB-2\n\nPack 1 pick 2:\n--> BLB-3\n\n',
    );
    expect(writes).toHaveLength(3);
  });
});

describe('draft log text', () => {
  it('names the file by time and draft', () => {
    expect(draftLogName('D1', new Date(2026, 11, 8, 9, 5, 3))).toBe('Draft_20261208_090503_D1.draft');
  });

  it('formats the header time the Java way', () => {
    expect(draftLogHeader('D1', ['A'], new Date(2026, 11, 8, 0, 5, 3))).toBe(
      'Event #: D1\nTime:    12/8/2026 12:05:03 AM\nPlayers:\n    A\n\n',
    );
  });

  it('heads a pack on its first pick, and logs a one-card booster at once', () => {
    expect(draftLogPick('BLB', 2, 4, 'B', ['A', 'B'])).toBe('Pack 2 pick 4:\n    A\n--> B\n\n');
    expect(logOnBooster(['A'], 'A', ['C'], 'BLB', 1, 15)).toBe('Pack 1 pick 15:\n--> C\n\n');
    expect(logOnBooster(null, null, ['A', 'B'], 'BLB', 1, 1)).toBe('');
    expect(logSetCode(['BLB'], 2)).toBe('   ');
  });
});

describe('card sorting', () => {
  const c = (name: string, extra: Partial<SortableCard> = {}): SortableCard => ({
    name,
    manaCost: '',
    manaValue: 0,
    types: ['Creature'],
    supertypes: [],
    rules: [],
    rarity: 'C',
    colors: '',
    ...extra,
  });

  it('sorts by name, then by color in the engine order, one pile per color', () => {
    const list = [
      c('Zebra', { colors: 'W' }),
      c('Ant', { colors: 'G' }),
      c('Golem'),
      c('Bear', { colors: 'G' }),
      c('Pair', { colors: 'RG' }),
      c('Bat', { colors: 'B' }),
    ];
    const piles = sortIntoPiles(list, (x) => x, 'Color', true);
    expect(piles.map((p) => [p.category, p.cards.map((x) => x.name)])).toEqual([
      ['{C}', ['Golem']],
      ['{B}', ['Bat']],
      ['{G}', ['Ant', 'Bear']],
      ['{W}', ['Zebra']],
      ['{R}{G}', ['Pair']],
    ]);
  });

  it('piles by mana value and rarity, and makes one pile without piles', () => {
    const list = [c('B', { manaValue: 2, rarity: 'R' }), c('A', { manaValue: 2 }), c('C', { manaValue: 1 })];
    expect(sortIntoPiles(list, (x) => x, 'Casting Cost', true).map((p) => p.category)).toEqual([
      'CMC: 1',
      'CMC: 2',
    ]);
    expect(sortIntoPiles(list, (x) => x, 'Rarity', true).map((p) => p.category)).toEqual(['Common', 'Rare']);
    expect(sortIntoPiles(list, (x) => x, 'Name', false)).toEqual([
      { category: '', cards: [list[1], list[0], list[2]] },
    ]);
  });

  it('reads color identity from cost and rules, not reminder text', () => {
    expect(colorIdentity(c('x', { manaCost: '{1}{G}', rules: ['{T}: Add {W}.'] }))).toBe('WG');
    expect(colorIdentity(c('x', { rules: ['<i>({U} reminder)</i>'] }))).toBe('');
    expect(colorIdentity(c('x', { rules: ['Pay {R/P}.'] }))).toBe('R');
  });
});

describe('booster layout', () => {
  it('fits up to three rows at the largest size', () => {
    expect(fitBooster(15, 1200, 800).cols).toBeGreaterThanOrEqual(5);
    expect(fitBooster(1, 1200, 800)).toEqual({ cols: 1, card: 250 });
    expect(fitBooster(0, 1200, 800).cols).toBe(1);
  });
});
