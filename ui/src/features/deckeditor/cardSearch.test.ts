import { describe, expect, it } from 'vitest';
import type { CatalogCard } from '@/state/catalog';
import {
  ALL_FILTERS,
  matchesCriteria,
  matchesPool,
  searchCards,
  tokens,
  typingSearch,
  type SearchFilters,
} from './cardSearch';

const card = (over: Partial<CatalogCard>): CatalogCard => ({
  name: 'Card',
  set: 'BLB',
  number: '1',
  manaCost: '',
  manaValue: 0,
  types: ['Creature'],
  supertypes: [],
  subtypes: [],
  rules: [],
  power: null,
  toughness: null,
  loyalty: null,
  defense: null,
  rarity: 'C',
  colors: '',
  frameColor: '',
  layout: 'normal',
  otherSide: null,
  className: '',
  ...over,
});
const f = (over: Partial<SearchFilters>): SearchFilters => ({ ...ALL_FILTERS, ...over });
const names = (cards: CatalogCard[]) => cards.map((c) => `${c.name}/${c.set}`);

describe('criteria', () => {
  it('never finds back faces or split halves', () => {
    expect(matchesCriteria(card({ layout: 'back' }), ALL_FILTERS)).toBe(false);
    expect(matchesCriteria(card({ layout: 'split-half' }), ALL_FILTERS)).toBe(false);
    expect(matchesCriteria(card({ layout: 'mdfc' }), ALL_FILTERS)).toBe(true);
  });

  it('ORs the colours, C meaning colourless', () => {
    const gold = card({ colors: 'WU' });
    const colourless = card({ colors: '' });
    expect(matchesCriteria(gold, f({ colors: ['U'] }))).toBe(true);
    expect(matchesCriteria(gold, f({ colors: ['R', 'G'] }))).toBe(false);
    expect(matchesCriteria(colourless, f({ colors: ['R'] }))).toBe(false);
    expect(matchesCriteria(colourless, f({ colors: ['C'] }))).toBe(true);
    expect(matchesCriteria(gold, f({ colors: ['C'] }))).toBe(false);
    expect(matchesCriteria(gold, f({ colors: [] }))).toBe(true);
  });

  it('ORs the types, every type or none meaning no clause', () => {
    const artifactCreature = card({ types: ['Artifact', 'Creature'] });
    const battle = card({ types: ['Battle'] });
    expect(matchesCriteria(artifactCreature, f({ types: ['Artifact'] }))).toBe(true);
    expect(matchesCriteria(artifactCreature, f({ types: ['Land', 'Instant'] }))).toBe(false);
    expect(matchesCriteria(battle, f({ types: ['Creature'] }))).toBe(false);
    expect(matchesCriteria(battle, ALL_FILTERS)).toBe(true);
    expect(matchesCriteria(battle, f({ types: [] }))).toBe(true);
  });

  it('maps the rarity toggles onto the catalog codes', () => {
    expect(matchesCriteria(card({ rarity: 'Bonus' }), f({ rarities: ['Special'] }))).toBe(true);
    expect(matchesCriteria(card({ rarity: 'M' }), f({ rarities: ['Rare'] }))).toBe(false);
    expect(matchesCriteria(card({ rarity: null }), ALL_FILTERS)).toBe(false);
    expect(matchesCriteria(card({ rarity: null }), f({ rarities: [] }))).toBe(true);
  });

  it('limits to the chosen sets', () => {
    expect(matchesCriteria(card({ set: 'BLB' }), f({ setCodes: ['DSK', 'BLB'] }))).toBe(true);
    expect(matchesCriteria(card({ set: 'M21' }), f({ setCodes: ['DSK', 'BLB'] }))).toBe(false);
  });
});

describe('text search', () => {
  it('keeps quoted phrases as one lowercase token', () => {
    expect(tokens('Flying "Draw a Card"  haste')).toEqual(['flying', 'draw a card', 'haste']);
    expect(tokens('')).toEqual([]);
  });

  const catalog = [
    card({
      name: 'Mabel, Heir to Cragflame',
      set: 'BLB',
      subtypes: ['Mouse', 'Soldier'],
      supertypes: ['Legendary'],
    }),
    card({ name: 'Mabel, Heir to Cragflame', set: 'BLC' }),
    card({ name: 'Brazen Collector', rules: ['First strike', 'Whenever this attacks, add {R}.'] }),
    card({ name: 'Bonecrusher Giant', otherSide: 'Stomp', layout: 'adventure' }),
    card({ name: 'Delver of Secrets', otherSide: 'Insectile Aberration', layout: 'transform' }),
  ];

  it('needs every token in one scope', () => {
    expect(names(searchCards(catalog, f({ text: 'mouse legendary' }), null))).toEqual([
      'Mabel, Heir to Cragflame/BLB',
    ]);
    expect(names(searchCards(catalog, f({ text: 'mouse strike' }), null))).toEqual([]);
    expect(names(searchCards(catalog, f({ text: '"first strike"' }), null))).toEqual([
      'Brazen Collector/BLB',
    ]);
  });

  it('reads names with commas as spaces, and both faces', () => {
    expect(searchCards(catalog, f({ text: 'mabel heir' }), null)).toHaveLength(2);
    expect(names(searchCards(catalog, f({ text: 'stomp' }), null))).toEqual(['Bonecrusher Giant/BLB']);
    expect(names(searchCards(catalog, f({ text: 'giant // stomp' }), null))).toEqual([
      'Bonecrusher Giant/BLB',
    ]);
    expect(names(searchCards(catalog, f({ text: 'aberration' }), null))).toEqual(['Delver of Secrets/BLB']);
  });

  it('honours the scopes', () => {
    expect(searchCards(catalog, f({ text: 'mouse', inTypes: false }), null)).toEqual([]);
    expect(searchCards(catalog, f({ text: 'strike', inRules: false }), null)).toEqual([]);
    expect(searchCards(catalog, f({ text: 'brazen', inNames: false }), null)).toEqual([]);
  });

  it('keeps one printing per name when unique', () => {
    expect(names(searchCards(catalog, f({ text: 'mabel', unique: true }), null))).toEqual([
      'Mabel, Heir to Cragflame/BLB',
    ]);
  });

  it('filters to Penny Dreadful once the list is known', () => {
    const penny = new Set(['Brazen Collector']);
    expect(names(searchCards(catalog, f({ pennyOnly: true }), penny))).toEqual(['Brazen Collector/BLB']);
    expect(searchCards(catalog, f({ pennyOnly: true }), null)).toHaveLength(catalog.length);
  });
});

describe('booster mode', () => {
  it('ORs the colours and types with nothing chosen matching nothing', () => {
    const bear = card({ colors: 'G', types: ['Creature'] });
    expect(matchesPool(bear, ALL_FILTERS)).toBe(true);
    expect(matchesPool(bear, f({ colors: [] }))).toBe(false);
    expect(matchesPool(bear, f({ types: [] }))).toBe(false);
    expect(matchesPool(card({ colors: '' }), f({ colors: ['C'] }))).toBe(true);
    // every type chosen still needs one of them
    expect(matchesPool(card({ types: ['Battle'] }), ALL_FILTERS)).toBe(false);
  });

  it('ignores rarity and Penny Dreadful but keeps sets and the text', () => {
    const opened = [
      card({ name: 'Bear', rarity: 'M' }),
      card({ name: 'Bear', rarity: 'M' }),
      card({ name: 'Elk', set: 'M21' }),
    ];
    const pool = (over: Partial<SearchFilters>) => searchCards(opened, f(over), new Set(), true);
    expect(pool({ rarities: ['Common'], pennyOnly: true })).toHaveLength(3);
    expect(pool({ setCodes: ['M21'] })).toHaveLength(1);
    expect(pool({ text: 'bear' })).toHaveLength(2);
    expect(pool({ text: 'bear', unique: true })).toHaveLength(1);
  });
});

describe('typing search', () => {
  const catalog = [
    card({ name: 'Mabel, Heir to Cragflame', number: '1', rules: ['Other Mice you control get +1/+1.'] }),
    card({
      name: 'Mabel, Heir to Cragflame',
      number: '2',
      rules: ['Other Mice you control get +1/+1. Ward'],
    }),
    card({ name: 'Flowerfoot Swordmaster', rules: ['Offspring {2}', 'Flying'] }),
    card({ name: 'Mind Drill Assailant', rules: ['Threshold - as long as seven or more cards...'] }),
    card({ name: 'Odd@Name', rules: [] }),
  ];

  it('gives what a full search gives, keystroke by keystroke and back', () => {
    const search = typingSearch();
    for (const text of [
      '',
      'm',
      'ma',
      'mab',
      'mabel',
      'mabel w',
      'mabel',
      'mi',
      'mind',
      'f',
      'fly',
      'd@',
      'd@n',
      'x',
    ]) {
      for (const unique of [false, true]) {
        const filters = { ...ALL_FILTERS, text, unique };
        expect(names(search(catalog, filters, null))).toEqual(names(searchCards(catalog, filters, null)));
      }
    }
  });

  it('starts over when another filter changes', () => {
    const search = typingSearch();
    expect(search(catalog, { ...ALL_FILTERS, text: 'mabel', inNames: false }, null)).toHaveLength(0);
    expect(search(catalog, { ...ALL_FILTERS, text: 'mabel heir' }, null)).toHaveLength(2);
  });
});
