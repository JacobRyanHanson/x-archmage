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
/** the deck editor's other list columns, sortable from their headers (not in the sort menus) */
export const COLUMN_SORTS = ['Stats', 'Set', 'Number', 'Copies'] as const;
export type SortBy = (typeof SORT_BY)[number] | (typeof COLUMN_SORTS)[number];

/** what sorting needs of a card (its subtypes, when known, order within the Card Type sort's piles) */
export type SortableCard = Pick<
  CatalogCard,
  'name' | 'manaCost' | 'manaValue' | 'types' | 'supertypes' | 'rules' | 'rarity' | 'colors'
> &
  Partial<Pick<CatalogCard, 'subtypes' | 'set' | 'number' | 'power' | 'toughness'>> & {
    /** how many of it a deck has (the deck list's # column) */
    copies?: number;
  };

interface Order {
  /** what the order compares: a number, or a string compared as Java's String.compareTo does */
  key: (card: SortableCard) => number | string;
  category: (card: SortableCard) => string;
  /** within a category, before the name: what keeps like cards together (a type's subtypes, the same cost) */
  within?: (card: SortableCard) => string;
  /** what puts cards in one pile, when not the key: names by their first letter */
  group?: (card: SortableCard) => string;
}

/** a name's first character, as the names sort (by code unit): "#" for the digits and symbols before A */
const initial = (card: SortableCard) => {
  const first = card.name.charAt(0);
  return first < 'A' ? '#' : first;
};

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

/** a power or toughness as a number: "*" (and "*+1"…) before 0 */
const statValue = (stat: string | null | undefined) => {
  const n = parseInt(stat ?? '', 10);
  return Number.isNaN(n) ? 0 : n + 1;
};

/** a collector number in its numeric order ("9" before "10", "10a" after "10") */
const collectorOrder = (number: string | undefined) => {
  const digits = /^\d+/.exec(number ?? '')?.[0] ?? '';
  return `${digits.padStart(6, '0')}${(number ?? '').slice(digits.length)}`;
};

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
  Name: { key: (card) => card.name, category: initial, group: initial },
  Rarity: { key: (card) => rarityOf(card)[0], category: (card) => rarityOf(card)[1] },
  Unsorted: { key: () => 0, category: () => '' },
  // creatures by power, then toughness ("*" before 0); everything else after them
  Stats: {
    key: (card) =>
      card.types.includes('Creature') ? statValue(card.power) * 1000 + statValue(card.toughness) : 1e9,
    category: (card) =>
      card.types.includes('Creature') ? `${card.power ?? ''}/${card.toughness ?? ''}` : '-',
  },
  Set: {
    key: (card) => card.set ?? '',
    category: (card) => card.set ?? '',
    within: (card) => collectorOrder(card.number),
  },
  Number: {
    key: (card) => collectorOrder(card.number),
    category: (card) => card.number ?? '',
  },
  Copies: {
    key: (card) => card.copies ?? 1,
    category: (card) => plural(card.copies ?? 1, 'copy', 'copies'),
  },
};

/**
 * each sort's key, and its order within that key, by card object: the catalog's cards are the same objects from one
 * sort to the next
 */
const keyCache = Object.fromEntries(
  [...SORT_BY, ...COLUMN_SORTS].map((s) => [s, new WeakMap<SortableCard, [number | string, string]>()]),
) as Record<SortBy, WeakMap<SortableCard, [number | string, string]>>;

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

/** one key of a sort by several: Color, then Casting Cost… each in its own direction */
export interface SortKey {
  by: SortBy;
  descending?: boolean;
}

/**
 * The sorted cards, one pile per category with piles on, else a single pile. Sorted by each key in turn (a
 * descending key reverses its own categories), then by name; the piles are the first key's. A single SortBy sorts
 * as it always did; no keys: by name, in one pile.
 */
export function sortIntoPiles<T>(
  cards: T[],
  cardOf: (item: T) => SortableCard | undefined,
  sort: SortBy | readonly SortKey[],
  piles: boolean,
  descending = false,
): Pile<T>[] {
  const keys = (typeof sort === 'string' ? [{ by: sort, descending }] : sort).filter(
    (k) => k.by !== 'Unsorted',
  );
  const orders = keys.map((k) => ({
    order: ORDERS[k.by],
    cache: keyCache[k.by],
    direction: k.descending ? -1 : 1,
  }));
  // each card's keys worked out once (a colour identity reads the rules), not in every comparison of the sort, and
  // kept for the next sort of the same cards
  const keyed: { item: T; card: SortableCard; key: (number | string)[]; within: string[] }[] = [];
  for (const item of cards) {
    const card = cardOf(item);
    if (!card) continue;
    const key: (number | string)[] = [];
    const within: string[] = [];
    for (const { order, cache } of orders) {
      let value = cache.get(card);
      if (value === undefined) cache.set(card, (value = [order.key(card), order.within?.(card) ?? '']));
      key.push(value[0]);
      within.push(value[1]);
    }
    keyed.push({ item, card, key, within });
  }
  // by each order's key, then by name: the old sort by name followed by a stable sort by the order (the Card Type
  // sort's subtypes between the two)
  keyed.sort((a, b) => {
    for (let i = 0; i < orders.length; i++) {
      const by =
        orders[i]!.direction * compareKeys(a.key[i]!, b.key[i]!) ||
        compareStrings(a.within[i]!, b.within[i]!);
      if (by) return by;
    }
    return compareStrings(a.card.name, b.card.name);
  });
  const first = orders[0]?.order;
  if (!piles || !first) return keyed.length ? [{ category: '', cards: keyed.map((k) => k.item) }] : [];
  const result: Pile<T>[] = [];
  const groupOf = (k: (typeof keyed)[number]) => (first.group ? first.group(k.card) : k.key[0]);
  let lastKey: number | string | undefined;
  for (const k of keyed) {
    const last = result.at(-1);
    const key = groupOf(k);
    if (last && key === lastKey) last.cards.push(k.item);
    else result.push({ category: first.category(k.card), cards: [k.item] });
    lastKey = key;
  }
  return result;
}

/**
 * A click on a column header (the deck editor's lists): sort by that column alone, or flip it when it is the only
 * key; Shift adds it as the next key (or flips it, when already there); Ctrl (⌘) takes it out of the sort.
 */
export function clickSort(
  keys: readonly SortKey[],
  by: SortBy,
  e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
): SortKey[] {
  const at = keys.findIndex((k) => k.by === by);
  const here = keys[at];
  if (e.ctrlKey || e.metaKey) return keys.filter((k) => k.by !== by);
  if (e.shiftKey)
    return here ? keys.map((k) => (k === here ? { by, descending: !k.descending } : k)) : [...keys, { by }];
  if (here && keys.length === 1) return [{ by, descending: !here.descending }];
  return [{ by, descending: here?.descending ?? false }];
}

/** a sort saved before sorts by several keys: its one key and direction ('Unsorted': none) */
export const sortKeysOf = (saved: { sort?: SortKey[]; sortBy?: SortBy; descending?: boolean }): SortKey[] =>
  saved.sort ??
  (saved.sortBy && saved.sortBy !== 'Unsorted' ? [{ by: saved.sortBy, descending: !!saved.descending }] : []);
