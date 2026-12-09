import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeckView, TableClientMessage } from '@/bridge/types';
import { sortIntoGrid, type SortableCard } from '@/components/mtg/cardSort';
import { useApp } from '@/state/app';
import { usePrefs } from '@/state/prefs';
import {
  FREE_EDITOR,
  addCards,
  addPrinting,
  appendToEditor,
  duplicateCards,
  loadIntoEditor,
  newDeck,
  openFreeEditor,
  removeCards,
  removePrinting,
  cardsOnly,
  closeEditor,
  dropOnlineEditors,
  editorTitle,
  hideCards,
  modeOf,
  moveAllToSideboard,
  moveCards,
  openServerEditor,
  showAllHidden,
  submitEditor,
  submitLater,
  useEditors,
} from './editor-store';
import { timeLeft } from '@/lib/time';

const { calls, handlers, record } = vi.hoisted(() => {
  const calls: unknown[][] = [];
  const handlers: Record<string, (...args: unknown[]) => unknown> = {};
  const record =
    (kind: string) =>
    async (method: string, ...args: unknown[]) => {
      calls.push([method, ...args]);
      return handlers[method]?.(...args) ?? (kind === 'cards' ? { content: 'NAME:x' } : null);
    };
  return { calls, handlers, record };
});
vi.mock('@/bridge/client', () => ({
  session: vi.fn(record('session')),
  bridgeApi: vi.fn(record('bridge')),
  cards: vi.fn(record('cards')),
}));
vi.mock('@/state/catalog', () => ({
  useCatalog: { getState: () => ({ load: async () => undefined }) },
  lookupPrinting: (set: string, number: string) => ({ name: `${set}-${number}` }),
}));

const deck = (main: string[], side: string[], name = 'Pool'): DeckView =>
  ({
    name,
    cards: Object.fromEntries(
      main.map((n) => [`m${n}`, { id: `m${n}`, expansionSetCode: 'BLB', cardNumber: n }]),
    ),
    sideboard: Object.fromEntries(
      side.map((n) => [`s${n}`, { id: `s${n}`, expansionSetCode: 'BLB', cardNumber: n }]),
    ),
  }) as unknown as DeckView;
const message = (time: number, flag = false, d = deck(['1', '2'], ['3'])): TableClientMessage =>
  ({ deck: d, currentTableId: 'T1', parentTableId: 'P1', time, flag }) as unknown as TableClientMessage;
const only = () => Object.values(useEditors.getState().editors)[0]!;
const methods = (name: string) => calls.filter((c) => c[0] === name);

beforeEach(() => {
  vi.useFakeTimers();
  calls.length = 0;
  for (const k of Object.keys(handlers)) delete handlers[k];
  useEditors.setState({ editors: {} });
  useApp.setState({ route: { screen: 'lobby' }, history: [] });
});
afterEach(() => {
  dropOnlineEditors();
  vi.useRealTimers();
});

describe('opening', () => {
  it('maps the callbacks to modes', () => {
    expect(modeOf('CONSTRUCT', false)).toBe('LIMITED_BUILDING');
    expect(modeOf('SIDEBOARD', true)).toBe('LIMITED_SIDEBOARD_BUILDING');
    expect(modeOf('SIDEBOARD', false)).toBe('SIDEBOARDING');
    expect(modeOf('VIEW_LIMITED_DECK', false)).toBe('VIEW_LIMITED_DECK');
  });

  it('names editors the old way', () => {
    expect(editorTitle('FREE_BUILDING', '', null)).toBe('Deck Editor');
    expect(editorTitle('SIDEBOARDING', 'Burn', 'T1')).toBe('Deck Editor - sideboarding - Burn - table T1');
  });

  it('opens with the deck and sideboard and shows it', () => {
    const id = openServerEditor('CONSTRUCT', message(600));
    expect(only()).toMatchObject({ mode: 'LIMITED_BUILDING', deckName: 'Pool', timeout: 600, tableId: 'T1' });
    expect(only().main.map((c) => c.cardNumber)).toEqual(['1', '2']);
    expect(only().side.map((c) => c.cardNumber)).toEqual(['3']);
    expect(useApp.getState().route).toEqual({ screen: 'construct', editorId: id });
  });

  it('a re-sent request only brings the editor forward, the clock is not reset', () => {
    openServerEditor('SIDEBOARD', message(120), 0);
    moveCards(only().id, [only().main[0]!.id], 'side');
    openServerEditor('SIDEBOARD', message(300), 50_000);
    expect(Object.keys(useEditors.getState().editors)).toHaveLength(1);
    expect(only()).toMatchObject({ timeout: 120, timeoutAt: 0 });
    expect(only().side).toHaveLength(2);
  });

  it('a view ignores the time (it is the open requests) and runs no clock', () => {
    openServerEditor('VIEW_LIMITED_DECK', message(3));
    expect(only().timeout).toBe(0);
    vi.advanceTimersByTime(5000);
    expect(methods('updateDeck')).toHaveLength(0);
  });
});

describe('clock and autosave', () => {
  it('sends the deck each second it changed and closes at zero without submitting', async () => {
    useApp.setState({ route: { screen: 'lobby' } });
    openServerEditor('SIDEBOARD', message(3));
    await vi.advanceTimersByTimeAsync(2000);
    // unchanged after the first send: nothing more
    expect(methods('updateDeck')).toHaveLength(1);
    expect(methods('updateDeck')[0]).toEqual([
      'updateDeck',
      'T1',
      {
        name: 'Pool',
        cards: [
          { cardName: 'BLB-1', setCode: 'BLB', cardNumber: '1', amount: 1 },
          { cardName: 'BLB-2', setCode: 'BLB', cardNumber: '2', amount: 1 },
        ],
        sideboard: [{ cardName: 'BLB-3', setCode: 'BLB', cardNumber: '3', amount: 1 }],
      },
    ]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(useEditors.getState().editors).toEqual({});
    expect(methods('submitDeck')).toHaveLength(0);
    expect(useApp.getState().route).toEqual({ screen: 'lobby' });
    await vi.advanceTimersByTimeAsync(3000);
    expect(methods('updateDeck').length).toBeLessThanOrEqual(3);
  });

  it('sends a changed deck again', async () => {
    const id = openServerEditor('SIDEBOARD', message(60));
    await vi.advanceTimersByTimeAsync(1000);
    expect(methods('updateDeck')).toHaveLength(1);
    moveCards(id, [only().main[0]!.id], 'side');
    await vi.advanceTimersByTimeAsync(3000);
    expect(methods('updateDeck')).toHaveLength(2);
    expect((methods('updateDeck')[1]![2] as { sideboard: unknown[] }).sideboard).toHaveLength(2);
  });

  it('no time means no clock and no autosave', async () => {
    openServerEditor('CONSTRUCT', message(0));
    await vi.advanceTimersByTimeAsync(5000);
    expect(methods('updateDeck')).toHaveLength(0);
    expect(only()).toBeDefined();
  });

  it('counts whole seconds down to zero', () => {
    expect(timeLeft({ timeout: 90, timeoutAt: 0 }, 30_500)).toBe(60);
    expect(timeLeft({ timeout: 90, timeoutAt: 0 }, 99_000)).toBe(0);
  });
});

describe('submit', () => {
  it('a refused submit keeps the editor but stops the autosave for good', async () => {
    handlers.submitDeck = () => false;
    openServerEditor('SIDEBOARD', message(60));
    expect(await submitEditor(only().id)).toBe(false);
    const sent = methods('updateDeck').length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(methods('updateDeck')).toHaveLength(sent);
    expect(only()).toBeDefined();
  });

  it('an accepted submit closes it and returns to the lobby', async () => {
    handlers.submitDeck = () => true;
    const id = openServerEditor('SIDEBOARD', message(60));
    expect(await submitEditor(id)).toBe(true);
    expect(useEditors.getState().editors).toEqual({});
    expect(useApp.getState().route).toEqual({ screen: 'lobby' });
  });

  it('building a limited deck saves a copy to gamelogs when the preference is on', async () => {
    handlers.submitDeck = () => true;
    usePrefs.setState({ draftLimitedAutoSave: true });
    const id = openServerEditor('CONSTRUCT', message(60));
    await submitEditor(id);
    await vi.advanceTimersByTimeAsync(0);
    expect(methods('exportDeck')[0]?.[1]).toBe('XMAGE');
    const write = methods('appendGameLog')[0]!;
    expect(write[1]).toMatch(/^\d{8}_\d{6}_limited\.dck$/);
    expect(write.slice(2)).toEqual(['NAME:x', true]);
  });

  it('no copy when sideboarding or with the preference off', async () => {
    handlers.submitDeck = () => true;
    usePrefs.setState({ draftLimitedAutoSave: false });
    await submitEditor(openServerEditor('CONSTRUCT', message(60)));
    usePrefs.setState({ draftLimitedAutoSave: true });
    await submitEditor(openServerEditor('SIDEBOARD', message(60)));
    await vi.advanceTimersByTimeAsync(0);
    expect(methods('appendGameLog')).toHaveLength(0);
  });

  it('submit in 1 min sends the deck as it is a minute later', async () => {
    handlers.submitDeck = () => true;
    const id = openServerEditor('CONSTRUCT', message(600));
    submitLater(id, Date.now());
    submitLater(id, Date.now());
    moveAllToSideboard(id);
    await vi.advanceTimersByTimeAsync(60_000);
    const submits = methods('submitDeck');
    expect(submits).toHaveLength(1);
    expect((submits[0]![2] as { cards: unknown[] }).cards).toEqual([]);
    expect(useEditors.getState().editors).toEqual({});
  });
});

describe('moves', () => {
  it('moves the same cards between the deck and the sideboard', () => {
    const id = openServerEditor('CONSTRUCT', message(0));
    const [a] = only().main;
    moveCards(id, [a!.id], 'side');
    expect(only().side.map((c) => c.id)).toContain(a!.id);
    moveCards(id, [a!.id], 'main');
    expect(only().main.at(-1)!.id).toBe(a!.id);
    moveAllToSideboard(id);
    expect(only().main).toEqual([]);
    expect(only().side).toHaveLength(3);
  });

  it('hiding a deck card sends it to the sideboard; hidden cards stay in the deck sent', () => {
    const id = openServerEditor('CONSTRUCT', message(0));
    const a = only().main[0]!;
    hideCards(id, [a.id], 'main');
    expect(only().hidden).toEqual([a.id]);
    expect(only().side.map((c) => c.id)).toContain(a.id);
    expect(cardsOnly(only()).sideboard).toHaveLength(2);
    showAllHidden(id);
    expect(only().hidden).toEqual([]);
  });

  it('adds lands to the deck', () => {
    const id = openServerEditor('CONSTRUCT', message(0));
    addCards(id, [{ setCode: 'BLB', cardNumber: '278' }]);
    expect(only().main.at(-1)).toMatchObject({ setCode: 'BLB', cardNumber: '278' });
  });

  it('a view closes back to where it was opened from', () => {
    useApp.setState({ route: { screen: 'game', gameId: 'G' }, history: [] });
    const id = openServerEditor('VIEW_LIMITED_DECK', message(0));
    closeEditor(id);
    expect(useApp.getState().route).toEqual({ screen: 'game', gameId: 'G' });
  });
});

describe('deck grid', () => {
  const c = (name: string, types: string[], colors = ''): SortableCard => ({
    name,
    types,
    colors,
    manaCost: '',
    manaValue: 0,
    supertypes: [],
    rules: [],
    rarity: 'C',
  });

  it('puts creatures in a first row under the same columns', () => {
    const list = [c('Bear', ['Creature'], 'G'), c('Bolt', ['Instant'], 'R'), c('Giant', ['Creature'], 'R')];
    const grid = sortIntoGrid(list, (x) => x, 'Color', true);
    expect(grid.columns).toEqual(['{G}', '{R}']);
    expect(grid.rows.map((row) => row.map((stack) => stack.map((x) => x.name)))).toEqual([
      [['Bear'], ['Giant']],
      [[], ['Bolt']],
    ]);
    expect(sortIntoGrid(list, (x) => x, 'Unsorted', false).rows).toEqual([
      [['Bear', 'Bolt', 'Giant'].map((n) => list.find((x) => x.name === n))],
    ]);
  });
});

describe('free building', () => {
  const free = () => useEditors.getState().editors[FREE_EDITOR]!;
  const printings = (list: { setCode: string; cardNumber: string }[]) =>
    list.map((c) => `${c.setCode}-${c.cardNumber}`);

  it('opens one free editor and keeps it', () => {
    openFreeEditor();
    expect(useApp.getState().route).toEqual({ screen: 'construct', editorId: FREE_EDITOR });
    addPrinting(FREE_EDITOR, 'BLB', '1', 'main');
    openFreeEditor();
    expect(free().mode).toBe('FREE_BUILDING');
    expect(printings(free().main)).toEqual(['BLB-1']);
    dropOnlineEditors();
    expect(free()).toBeDefined();
  });

  it('loads a deck with its amounts expanded, replacing the old one', () => {
    openFreeEditor();
    addPrinting(FREE_EDITOR, 'M21', '9', 'side');
    hideCards(FREE_EDITOR, [free().side[0]!.id], 'side');
    loadIntoEditor(FREE_EDITOR, {
      name: 'Mice',
      cards: [
        { cardName: 'a', setCode: 'BLB', cardNumber: '1', amount: 3 },
        { cardName: 'b', setCode: 'BLB', cardNumber: '2', amount: 1 },
      ],
      sideboard: [{ cardName: 'c', setCode: 'BLB', cardNumber: '3', amount: 2 }],
    } as never);
    expect(free().deckName).toBe('Mice');
    expect(printings(free().main)).toEqual(['BLB-1', 'BLB-1', 'BLB-1', 'BLB-2']);
    expect(printings(free().side)).toEqual(['BLB-3', 'BLB-3']);
    expect(free().hidden).toEqual([]);
    expect(new Set(free().main.map((c) => c.id)).size).toBe(4);
  });

  it('appends an import, and New empties the deck', () => {
    openFreeEditor();
    addPrinting(FREE_EDITOR, 'BLB', '1', 'main');
    appendToEditor(FREE_EDITOR, {
      name: 'ignored',
      cards: [{ cardName: 'b', setCode: 'BLB', cardNumber: '2', amount: 2 }],
      sideboard: [],
    } as never);
    expect(printings(free().main)).toEqual(['BLB-1', 'BLB-2', 'BLB-2']);
    expect(free().deckName).toBe('');
    newDeck(FREE_EDITOR);
    expect(free().main).toEqual([]);
  });

  it('removes cards by id, or one copy of a printing per zone', () => {
    openFreeEditor();
    for (const zone of ['main', 'main', 'side'] as const) addPrinting(FREE_EDITOR, 'BLB', '1', zone);
    addPrinting(FREE_EDITOR, 'BLB', '2', 'main');
    removePrinting(FREE_EDITOR, 'BLB', '1', 'side');
    expect(free().side).toEqual([]);
    removePrinting(FREE_EDITOR, 'BLB', '1', 'side');
    expect(printings(free().main)).toEqual(['BLB-1', 'BLB-1', 'BLB-2']);
    removePrinting(FREE_EDITOR, 'BLB', '1', 'main');
    expect(printings(free().main)).toEqual(['BLB-1', 'BLB-2']);
    removeCards(FREE_EDITOR, [free().main[1]!.id]);
    expect(printings(free().main)).toEqual(['BLB-1']);
  });

  it('duplicates the selected cards in their own zone', () => {
    openFreeEditor();
    addPrinting(FREE_EDITOR, 'BLB', '1', 'side');
    addPrinting(FREE_EDITOR, 'BLB', '2', 'side');
    duplicateCards(FREE_EDITOR, [free().side[1]!.id], 'side');
    expect(printings(free().side)).toEqual(['BLB-1', 'BLB-2', 'BLB-2']);
    expect(free().main).toEqual([]);
  });
});
