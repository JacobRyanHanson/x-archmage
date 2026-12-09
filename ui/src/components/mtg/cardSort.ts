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

/** what sorting needs of a card */
export type SortableCard = Pick<
  CatalogCard,
  'name' | 'manaCost' | 'manaValue' | 'types' | 'supertypes' | 'rules' | 'rarity' | 'colors'
>;

interface Order {
  compare: (a: SortableCard, b: SortableCard) => number;
  category: (card: SortableCard) => string;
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
    compare: (a, b) => compareStrings(`[${a.types.join(', ')}]`, `[${b.types.join(', ')}]`),
    category: (card) => card.types.join(', '),
  },
  'Casting Cost': {
    compare: (a, b) => a.manaValue - b.manaValue,
    category: (card) => `CMC: ${card.manaValue}`,
  },
  Color: {
    compare: (a, b) => colorRank(a.colors) - colorRank(b.colors),
    category: (card) => symbols(card.colors),
  },
  'Color Identity': {
    compare: (a, b) => identityHash(colorIdentity(a)) - identityHash(colorIdentity(b)),
    category: (card) => symbols(colorIdentity(card)),
  },
  Name: {
    compare: (a, b) => compareStrings(a.name, b.name),
    category: (card) => card.name,
  },
  Rarity: {
    compare: (a, b) => rarityOf(a)[0] - rarityOf(b)[0],
    category: (card) => rarityOf(card)[1],
  },
  Unsorted: { compare: () => 0, category: () => '' },
};

/** Java's String.compareTo: by UTF-16 code unit, not by locale */
function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export interface Pile<T> {
  /** "<category>" for the column's count label; empty without piles */
  category: string;
  cards: T[];
}

/** The sorted cards, one pile per category with piles on, else a single pile. */
export function sortIntoPiles<T>(
  cards: T[],
  cardOf: (item: T) => SortableCard | undefined,
  sortBy: SortBy,
  piles: boolean,
): Pile<T>[] {
  const order = ORDERS[sortBy];
  const known = cards.filter((c) => cardOf(c));
  const card = (item: T) => cardOf(item)!;
  const sorted = [...known]
    .sort((a, b) => ORDERS.Name.compare(card(a), card(b)))
    .sort((a, b) => order.compare(card(a), card(b)));
  if (!piles) return sorted.length ? [{ category: '', cards: sorted }] : [];
  const result: Pile<T>[] = [];
  for (const item of sorted) {
    const last = result.at(-1);
    if (last && order.compare(card(item), card(last.cards[0]!)) === 0) last.cards.push(item);
    else result.push({ category: order.category(card(item)), cards: [item] });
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

/**
 * DragCardGrid.resort: by name, then one column per category of the sort; with separate creatures the creatures
 * take a first row and everything else a second, in the same columns.
 */
export function sortIntoGrid<T>(
  cards: T[],
  cardOf: (item: T) => SortableCard | undefined,
  sortBy: SortBy,
  separateCreatures: boolean,
): CardGrid<T> {
  const piles = sortIntoPiles(cards, cardOf, sortBy, true);
  const columns = piles.map((p) => p.category);
  if (!separateCreatures) return { columns, rows: piles.length ? [piles.map((p) => p.cards)] : [] };
  const creature = (item: T) => cardOf(item)!.types.includes('Creature');
  const rows = [
    piles.map((p) => p.cards.filter(creature)),
    piles.map((p) => p.cards.filter((c) => !creature(c))),
  ].filter((row) => row.some((stack) => stack.length));
  return { columns, rows };
}
