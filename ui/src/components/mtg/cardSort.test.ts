import { describe, expect, it } from 'vitest';
import { SORT_BY, sortIntoPiles, type SortableCard } from './cardSort';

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
