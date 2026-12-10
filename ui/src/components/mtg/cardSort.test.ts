import { describe, expect, it } from 'vitest';
import { clickSort, SORT_BY, sortIntoPiles, sortKeysOf, type SortableCard } from './cardSort';

const card = (name: string, over: Partial<SortableCard> = {}): SortableCard => ({
  name,
  manaCost: '',
  manaValue: 0,
  types: ['Creature'],
  supertypes: [],
  rules: [],
  rarity: 'C',
  colors: '',
  ...over,
});

const CARDS = [
  card('Shivan Dragon', { manaCost: '{4}{R}{R}', manaValue: 6, colors: 'R', rarity: 'R' }),
  card('Llanowar Elves', { manaCost: '{G}', manaValue: 1, colors: 'G' }),
  card('Counterspell', { manaCost: '{U}{U}', manaValue: 2, colors: 'U', types: ['Instant'], rarity: 'U' }),
  card('Forest', { types: ['Land'], supertypes: ['Basic'] }),
  card('Birds of Paradise', { manaCost: '{G}', manaValue: 1, colors: 'G', rarity: 'R' }),
  card('Lightning Helix', {
    manaCost: '{R}{W}',
    manaValue: 2,
    colors: 'RW',
    types: ['Instant'],
    rarity: 'U',
  }),
  card('Sol Ring', { manaCost: '{1}', manaValue: 1, types: ['Artifact'], rarity: 'U' }),
  card('Llanowar Elves', { manaCost: '{G}', manaValue: 1, colors: 'G' }),
];

describe('sortIntoPiles', () => {
  it.each(SORT_BY)('keeps every card and gives each category one pile (%s)', (sortBy) => {
    const piles = sortIntoPiles(CARDS, (c) => c, sortBy, true);
    expect(piles.flatMap((p) => p.cards)).toHaveLength(CARDS.length);
    const categories = piles.map((p) => p.category);
    expect(new Set(categories).size).toBe(categories.length);
    // within a pile, by name (by cost first under Casting Cost)
    const within = (c: SortableCard) => (sortBy === 'Casting Cost' ? `${c.manaCost}|${c.name}` : c.name);
    for (const pile of piles) {
      const names = pile.cards.map(within);
      expect(names).toEqual([...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    }
  });

  it('orders piles by the sort and names them as the old client did', () => {
    const byCost = sortIntoPiles(CARDS, (c) => c, 'Casting Cost', true);
    expect(byCost.map((p) => p.category)).toEqual(['CMC: 0', 'CMC: 1', 'CMC: 2', 'CMC: 6']);
    expect(byCost[1]!.cards.map((c) => c.name)).toEqual([
      'Sol Ring',
      'Birds of Paradise',
      'Llanowar Elves',
      'Llanowar Elves',
    ]);
    const byType = sortIntoPiles(CARDS, (c) => c, 'Card Type', true);
    expect(byType.map((p) => p.category)).toEqual(['Artifact', 'Creature', 'Instant', 'Land']);
    const byRarity = sortIntoPiles(CARDS, (c) => c, 'Rarity', true);
    expect(byRarity.map((p) => p.category)).toEqual(['Land', 'Common', 'Uncommon', 'Rare']);
  });

  it('without piles is one pile in the same order', () => {
    const piled = sortIntoPiles(CARDS, (c) => c, 'Color', true).flatMap((p) => p.cards);
    const flat = sortIntoPiles(CARDS, (c) => c, 'Color', false);
    expect(flat).toHaveLength(1);
    expect(flat[0]!.cards).toEqual(piled);
  });

  it('descending reverses the piles, the order within each kept', () => {
    const down = sortIntoPiles(CARDS, (c) => c, 'Casting Cost', true, true);
    expect(down.map((p) => p.category)).toEqual(['CMC: 6', 'CMC: 2', 'CMC: 1', 'CMC: 0']);
    expect(down[2]!.cards.map((c) => c.name)).toEqual([
      'Sol Ring',
      'Birds of Paradise',
      'Llanowar Elves',
      'Llanowar Elves',
    ]);
    const byName = sortIntoPiles(CARDS, (c) => c, 'Name', false, true)[0]!.cards.map((c) => c.name);
    expect(byName[0]).toBe('Sol Ring');
    expect(byName.at(-1)).toBe('Birds of Paradise');
  });

  it("keeps a type's subtypes together under Card Type, each by name", () => {
    const sorceries = [
      card('Wrath of God', { types: ['Sorcery'] }),
      card('Environmental Sciences', { types: ['Sorcery'], subtypes: ['Lesson'] }),
      card('Divination', { types: ['Sorcery'] }),
      card('Academic Probation', { types: ['Sorcery'], subtypes: ['Lesson'] }),
      card('Glimpse the Unthinkable', { types: ['Sorcery'] }),
    ];
    const [pile, ...rest] = sortIntoPiles(sorceries, (c) => c, 'Card Type', true);
    expect(rest).toHaveLength(0);
    expect(pile!.cards.map((c) => c.name)).toEqual([
      'Divination',
      'Glimpse the Unthinkable',
      'Wrath of God',
      'Academic Probation',
      'Environmental Sciences',
    ]);
  });

  it('keeps the same cost together under Casting Cost: no cost before {0}', () => {
    const zeros = [
      card('Ornithopter', { manaCost: '{0}', types: ['Artifact'] }),
      card('Forest', { types: ['Land'] }),
      card('Memnite', { manaCost: '{0}', types: ['Artifact'] }),
      card('Island', { types: ['Land'] }),
    ];
    const [pile] = sortIntoPiles(zeros, (c) => c, 'Casting Cost', true);
    expect(pile!.cards.map((c) => c.name)).toEqual(['Forest', 'Island', 'Memnite', 'Ornithopter']);
  });

  it('skips items without a card', () => {
    const items = [...CARDS.map((c) => ({ c })), { c: undefined }];
    expect(sortIntoPiles(items, (i) => i.c, 'Name', false)[0]!.cards).toHaveLength(CARDS.length);
  });
});

describe('sorting by several keys', () => {
  const names = (sort: Parameters<typeof sortIntoPiles>[2]) =>
    sortIntoPiles(CARDS, (c) => c, sort, false).flatMap((p) => p.cards.map((c) => c.name));

  it('sorts by each key in turn, each in its own direction, then by name', () => {
    expect(names([{ by: 'Color' }, { by: 'Casting Cost', descending: true }])).toEqual([
      'Sol Ring',
      'Forest',
      'Counterspell',
      'Birds of Paradise',
      'Llanowar Elves',
      'Llanowar Elves',
      'Shivan Dragon',
      'Lightning Helix',
    ]);
  });

  it('piles by the first key only', () => {
    const piles = sortIntoPiles(CARDS, (c) => c, [{ by: 'Rarity' }, { by: 'Name' }], true);
    expect(piles.map((p) => p.category)).toEqual(['Land', 'Common', 'Uncommon', 'Rare']);
  });

  it('sorts as a single SortBy did', () => {
    for (const by of SORT_BY)
      expect(names([{ by, descending: true }])).toEqual(
        names(by === 'Unsorted' ? [] : [{ by, descending: true }]),
      );
    expect(names([{ by: 'Color', descending: true }])).toEqual(
      sortIntoPiles(CARDS, (c) => c, 'Color', false, true).flatMap((p) => p.cards.map((c) => c.name)),
    );
  });

  it('sorts the list-only columns: stats, set, collector number, copies', () => {
    const cards = [
      card('A', { power: '3', toughness: '3', set: 'M21', number: '10' }),
      card('B', { power: '*', toughness: '1', set: 'M21', number: '9' }),
      card('C', { types: ['Instant'], set: 'DOM', number: '100a', copies: 4 }),
      card('D', { power: '3', toughness: '1', set: 'DOM', number: '100', copies: 2 }),
    ];
    const by = (sort: Parameters<typeof sortIntoPiles>[2]) =>
      sortIntoPiles(cards, (c) => c, sort, false).flatMap((p) => p.cards.map((c) => c.name));
    expect(by([{ by: 'Stats' }])).toEqual(['B', 'D', 'A', 'C']);
    expect(by([{ by: 'Set' }])).toEqual(['D', 'C', 'B', 'A']);
    expect(by([{ by: 'Number' }])).toEqual(['B', 'A', 'D', 'C']);
    expect(by([{ by: 'Copies', descending: true }])).toEqual(['C', 'D', 'A', 'B']);
  });
});

describe('clickSort', () => {
  const plain = { shiftKey: false, ctrlKey: false, metaKey: false };
  const shift = { ...plain, shiftKey: true };
  const ctrl = { ...plain, ctrlKey: true };

  it('click sorts by the column alone, and flips it when it is the only key', () => {
    expect(clickSort([{ by: 'Color' }, { by: 'Rarity' }], 'Name', plain)).toEqual([
      { by: 'Name', descending: false },
    ]);
    expect(clickSort([{ by: 'Name' }], 'Name', plain)).toEqual([{ by: 'Name', descending: true }]);
    expect(clickSort([{ by: 'Color' }, { by: 'Name', descending: true }], 'Name', plain)).toEqual([
      { by: 'Name', descending: true },
    ]);
  });

  it('Shift-click adds the next key, or flips one already there', () => {
    expect(clickSort([{ by: 'Color' }], 'Casting Cost', shift)).toEqual([
      { by: 'Color' },
      { by: 'Casting Cost' },
    ]);
    expect(clickSort([{ by: 'Color' }, { by: 'Casting Cost' }], 'Color', shift)).toEqual([
      { by: 'Color', descending: true },
      { by: 'Casting Cost' },
    ]);
  });

  it('Ctrl-click takes a key out', () => {
    expect(clickSort([{ by: 'Color' }, { by: 'Casting Cost' }], 'Color', ctrl)).toEqual([
      { by: 'Casting Cost' },
    ]);
  });

  it('reads a sort saved before several keys', () => {
    expect(sortKeysOf({ sortBy: 'Rarity', descending: true })).toEqual([{ by: 'Rarity', descending: true }]);
    expect(sortKeysOf({ sortBy: 'Unsorted', descending: false })).toEqual([]);
    expect(sortKeysOf({ sort: [{ by: 'Set' }], sortBy: 'Rarity' })).toEqual([{ by: 'Set' }]);
  });
});
