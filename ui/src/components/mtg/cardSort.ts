/**
 * The old client's card list sorting (CardsList + mage.client.util.comparators), shared by the draft picks and the
 * deck editor: cards are sorted by name, then (stably) by the chosen order; with piles on, each run of equal cards
 * becomes a column headed "<count> <category>".
 */
import { plural } from '@/lib/text';
import type { CatalogCard } from '@/state/catalog';
import { WUBRG } from './manaColors';

export const SORT_BY = [
  'Card Type',
  'Casting Cost',
  'Color',
  'Color Identity',
  'Name',
  'Rarity',
  'Unsorted',
] as const;
export type SortBy = (typeof SORT_BY)[number];

/** what sorting needs of a card (its subtypes, when known, order within the Card Type sort's piles) */
export type SortableCard = Pick<
  CatalogCard,
  'name' | 'manaCost' | 'manaValue' | 'types' | 'supertypes' | 'rules' | 'rarity' | 'colors'
> &
  Partial<Pick<CatalogCard, 'subtypes'>>;

interface Order {
  /** what the order compares: a number, or a string compared as Java's String.compareTo does */
  key: (card: SortableCard) => number | string;
  category: (card: SortableCard) => string;
  /** within a category, before the name: what keeps like cards together (a type's subtypes, the same cost) */
  within?: (card: SortableCard) => string;
}

/** ObjectColor.compareTo: colorless, black, blue, green, red, white, then multicolored */
function colorRank(colors: string): number {
  if (colors.length > 1) return 7;
  return { '': 0, B: 1, U: 2, G: 3, R: 4, W: 5 }[colors] ?? 0;
}

/** Rarity.getSorting; the catalog has only the code, so a basic land's "C" is told apart by its supertype */
const RARITY: Record<string, [number, string]> = {
  C: [2, 'Common'],
  U: [3, 'Uncommon'],
  R: [4, 'Rare'],
  M: [5, 'Mythic'],
  Special: [6, 'Special'],
  Bonus: [7, 'Bonus'],
};
function rarityOf(card: SortableCard): [number, string] {
  if (!card.rarity) return [0, ''];
  if (card.rarity === 'C' && card.supertypes.includes('Basic')) return [1, 'Land'];
  return RARITY[card.rarity] ?? [0, card.rarity];
}

/** a catalog rarity code's name ("M" → "Mythic"); an unknown code as it is */
export const rarityName = (code: string | null | undefined): string => RARITY[code ?? '']?.[1] ?? code ?? '';

/** "40 · 15 creatures · 17 lands": a pile's size and how many of its known cards are creatures and lands */
export function pileSummary(total: number, cards: (Pick<SortableCard, 'types'> | undefined)[]): string {
  const count = (type: string) => cards.filter((c) => c?.types.includes(type)).length;
  return `${total} · ${plural(count('Creature'), 'creature')} · ${plural(count('Land'), 'land')}`;
}

/** ManaUtil.getColorIdentity: the card's colors, its cost's symbols and the symbols in its rules (no reminder text) */
export function colorIdentity(card: SortableCard): string {
  return WUBRG.filter(
    (c) =>
      card.colors.includes(c) ||
      card.manaCost.includes(c) ||
      card.rules.some((rule) => new RegExp(`\\{.{0,2}${c}.{0,2}\\}`).test(rule.replace(/<i.*?<\/i>/gi, ''))),
  ).join('');
}

/** ManaUtil.getColorIdentityHash */
function identityHash(identity: string): number {
  return WUBRG.reduce((hash, c) => 23 * hash + (identity.includes(c) ? 1 : 0), 3);
}

const symbols = (colors: string) => [...colors].map((c) => `{${c}}`).join('') || '{C}';

const ORDERS: Record<SortBy, Order> = {
  'Card Type': {
    key: (card) => `[${card.types.join(', ')}]`,
    category: (card) => card.types.join(', '),
    within: (card) => card.subtypes?.join(' ') ?? '',
  },
  'Casting Cost': {
    key: (card) => card.manaValue,
    category: (card) => `CMC: ${card.manaValue}`,
    // the same cost together: no cost (a land) before {0}, {1}{R} before {R}{R}
    within: (card) => card.manaCost,
  },
  // the multicolored together by their colors
  Color: {
    key: (card) => colorRank(card.colors),
    category: (card) => symbols(card.colors),
    within: (card) => card.colors,
  },
  'Color Identity': {
    key: (card) => identityHash(colorIdentity(card)),
    category: (card) => symbols(colorIdentity(card)),
  },
  Name: { key: (card) => card.name, category: (card) => card.name },
  Rarity: { key: (card) => rarityOf(card)[0], category: (card) => rarityOf(card)[1] },
  Unsorted: { key: () => 0, category: () => '' },
};

/** each sort's keys by card object: the catalog's cards are the same objects from one sort to the next */
const keyCache = Object.fromEntries(
  SORT_BY.map((s) => [s, new WeakMap<SortableCard, number | string>()]),
) as Record<SortBy, WeakMap<SortableCard, number | string>>;

const compareKeys = (a: number | string, b: number | string) =>
  typeof a === 'number' && typeof b === 'number' ? a - b : compareStrings(String(a), String(b));

/** Java's String.compareTo: by UTF-16 code unit, not by locale */
function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export interface Pile<T> {
  /** "<category>" for the column's count label; empty without piles */
  category: string;
  cards: T[];
}

/** The sorted cards, one pile per category with piles on, else a single pile; descending: the categories reversed. */
export function sortIntoPiles<T>(
  cards: T[],
  cardOf: (item: T) => SortableCard | undefined,
  sortBy: SortBy,
  piles: boolean,
  descending = false,
): Pile<T>[] {
  const order = ORDERS[sortBy];
  // each card's key worked out once (a colour identity reads the rules), not in every comparison of the sort, and
  // kept for the next sort of the same cards
  const cache = keyCache[sortBy];
  const keyed: { item: T; card: SortableCard; key: number | string; within: string }[] = [];
  for (const item of cards) {
    const card = cardOf(item);
    if (!card) continue;
    let key = cache.get(card);
    if (key === undefined) cache.set(card, (key = order.key(card)));
    keyed.push({ item, card, key, within: order.within?.(card) ?? '' });
  }
  // by the order's key, then by name: the old sort by name followed by a stable sort by the order (the Card Type
  // sort's subtypes between the two)
  const direction = descending ? -1 : 1;
  keyed.sort(
    (a, b) =>
      direction * compareKeys(a.key, b.key) ||
      compareStrings(a.within, b.within) ||
      compareStrings(a.card.name, b.card.name),
  );
  if (!piles) return keyed.length ? [{ category: '', cards: keyed.map((k) => k.item) }] : [];
  const result: Pile<T>[] = [];
  let lastKey: number | string | undefined;
  for (const k of keyed) {
    const last = result.at(-1);
    if (last && k.key === lastKey) last.cards.push(k.item);
    else result.push({ category: order.category(k.card), cards: [k.item] });
    lastKey = k.key;
  }
  return result;
}

/** the deck grid's sorts (DragCardGrid.Sort), by their labels there */
export const GRID_SORTS: { value: SortBy; label: string }[] = [
  { value: 'Unsorted', label: 'No Sort' },
  { value: 'Card Type', label: 'Card Type' },
  { value: 'Casting Cost', label: 'Mana Value' },
  { value: 'Color', label: 'Color' },
  { value: 'Color Identity', label: 'Color Identity' },
  { value: 'Rarity', label: 'Rarity' },
];

export interface CardGrid<T> {
  /** one category label per column */
  columns: string[];
  /** rows × columns × the stack; two rows (creatures, then the rest) when creatures are separate */
  rows: T[][][];
}

/** DragCardGrid.resort: by name, then one column per category of the sort (one row of columns). */
export function sortIntoGrid<T>(
  cards: T[],
  cardOf: (item: T) => SortableCard | undefined,
  sortBy: SortBy,
  descending = false,
): CardGrid<T> {
  const piles = sortIntoPiles(cards, cardOf, sortBy, true, descending);
  return { columns: piles.map((p) => p.category), rows: piles.length ? [piles.map((p) => p.cards)] : [] };
}
