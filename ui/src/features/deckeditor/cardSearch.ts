/**
 * The deck editor's card search (CardSelector, docs/spec/client-behavior.md §5.5), run over the local catalog:
 * the database query's colour, type, rarity and set clauses, then Penny Dreadful, then the engine's text search
 * (CardTextPredicate) with its name / types / rules scopes and "unique".
 */
import type { CatalogCard } from '@/state/catalog';
import { cardTexts, haystackOf, indexCards } from '@/state/catalogIndex';

export const COLORS = ['R', 'G', 'U', 'B', 'W', 'C'] as const;
export type ColorKey = (typeof COLORS)[number];
export const TYPES = [
  'Land',
  'Creature',
  'Artifact',
  'Sorcery',
  'Instant',
  'Enchantment',
  'Planeswalker',
] as const;
export type TypeKey = (typeof TYPES)[number];
export const RARITIES = ['Common', 'Uncommon', 'Rare', 'Mythic', 'Special'] as const;
export type RarityKey = (typeof RARITIES)[number];

export interface SearchFilters {
  colors: ColorKey[];
  types: TypeKey[];
  rarities: RarityKey[];
  /** the chosen sets/formats' codes; empty = every set */
  setCodes: string[];
  pennyOnly: boolean;
  text: string;
  inNames: boolean;
  inTypes: boolean;
  inRules: boolean;
  unique: boolean;
}

/** every toggle on, as the old selector opened */
export const ALL_FILTERS: SearchFilters = {
  colors: [...COLORS],
  types: [...TYPES],
  rarities: [...RARITIES],
  setCodes: [],
  pennyOnly: false,
  text: '',
  inNames: true,
  inTypes: true,
  inRules: true,
  unique: false,
};

/** the catalog's rarity codes per toggle: common takes the basic lands too, special the bonus cards */
const RARITY_CODES: Record<RarityKey, string[]> = {
  Common: ['C'],
  Uncommon: ['U'],
  Rare: ['R'],
  Mythic: ['M'],
  Special: ['Special', 'Bonus'],
};

/** CardCriteria: nightCard = false and no split halves, always */
const searchable = (card: CatalogCard) => card.layout !== 'back' && card.layout !== 'split-half';

/** the query's clauses as one test, worked out once per search rather than once per card */
function criteria(f: SearchFilters): (card: CatalogCard) => boolean {
  const colors = f.colors.filter((c) => c !== 'C');
  const colorless = f.colors.includes('C');
  const types = f.types.length && f.types.length < TYPES.length ? f.types : null;
  const rarities = f.rarities.length ? new Set(f.rarities.flatMap((r) => RARITY_CODES[r])) : null;
  const sets = f.setCodes.length ? new Set(f.setCodes) : null;
  return (card) => {
    if (!searchable(card)) return false;
    if (f.colors.length) {
      const colored = colors.some((c) => card.colors.includes(c));
      if (!colored && !(colorless && card.colors === '')) return false;
    }
    if (types && !types.some((t) => card.types.includes(t))) return false;
    if (rarities && (!card.rarity || !rarities.has(card.rarity))) return false;
    if (sets && !sets.has(card.set)) return false;
    return true;
  };
}

/** the query's clauses; none chosen of a kind (or every type) means no clause of that kind */
export function matchesCriteria(card: CatalogCard, f: SearchFilters): boolean {
  return criteria(f)(card);
}

/**
 * Booster mode (Open Booster) filters the opened cards with predicates instead: an OR of the chosen colours and an
 * OR of the chosen types (nothing chosen matches nothing; every type still needs one of them), the chosen sets;
 * rarity and Penny Dreadful don't apply.
 */
export function matchesPool(card: CatalogCard, f: SearchFilters): boolean {
  const colored = f.colors.some((c) => (c === 'C' ? card.colors === '' : card.colors.includes(c)));
  if (!colored) return false;
  if (!f.types.some((t) => card.types.includes(t))) return false;
  if (f.setCodes.length && !f.setCodes.includes(card.set)) return false;
  return true;
}

/** "quoted phrases" are one token; everything else splits on whitespace; all lowercase */
export function tokens(text: string): string[] {
  return [...text.toLowerCase().matchAll(/"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2] ?? '');
}

/** textHasTokens: every token in the text, the text also searched with ", " as " " and in lowercase */
function hasAll(text: string, words: string[]): boolean {
  let searching = `${text}@${text.replace(/, /g, ' ')}`;
  searching += `@${searching.toLowerCase()}`;
  return words.every((w) => searching.includes(w));
}

const hasEvery = (hay: string, words: string[]) => words.every((w) => hay.includes(w));

/**
 * The whole search: criteria, Penny Dreadful, then the text (all tokens in one scope) and unique names. With
 * `pool` (booster mode) the cards are the opened boosters, filtered by matchesPool.
 */
export function searchCards(
  catalog: CatalogCard[],
  f: SearchFilters,
  pennyNames: ReadonlySet<string> | null,
  pool = false,
): CatalogCard[] {
  const words = tokens(f.text.trim());
  const exact = words.some((w) => w.includes('@'));
  if (words.length && !exact) indexCards(catalog);
  const matches = pool ? (card: CatalogCard) => matchesPool(card, f) : criteria(f);
  const penny = !pool && f.pennyOnly && pennyNames ? pennyNames : null;
  const seen = new Set<string>();
  const result: CatalogCard[] = [];
  for (const card of catalog) {
    if (!matches(card)) continue;
    if (penny && !penny.has(card.name)) continue;
    let found = !words.length;
    if (!found && exact) {
      const [names, rules, types] = cardTexts(card);
      found =
        (f.inNames && hasAll(names, words)) ||
        (f.inRules && hasAll(rules, words)) ||
        (f.inTypes && hasAll(types, words));
    } else if (!found) {
      const hay = haystackOf(card)!;
      found =
        (f.inNames && hasEvery(hay.names, words)) ||
        (f.inRules && hasEvery(hay.rules, words)) ||
        (f.inTypes && hasEvery(hay.types, words));
    }
    if (!found) continue;
    if (f.unique) {
      if (seen.has(card.name)) continue;
      seen.add(card.name);
    }
    result.push(card);
  }
  return result;
}

/**
 * searchCards for typing: when the text only grows (every earlier token still inside a new one) and nothing else
 * changed, the new results are among the last ones, so only those are searched again. Not with unique, whose
 * "first of each name" depends on the cards searched.
 */
export function typingSearch(): typeof searchCards {
  let last: {
    catalog: CatalogCard[];
    pennyNames: ReadonlySet<string> | null;
    pool: boolean;
    rest: string;
    words: string[];
    result: CatalogCard[];
  } | null = null;
  return (catalog, f, pennyNames, pool = false) => {
    const words = tokens(f.text.trim());
    const rest = JSON.stringify({ ...f, text: '' });
    const narrower =
      !!last &&
      !f.unique &&
      last.catalog === catalog &&
      last.pennyNames === pennyNames &&
      last.pool === pool &&
      last.rest === rest &&
      last.words.every((o) => words.some((n) => n.includes(o)));
    const result = searchCards(narrower ? last!.result : catalog, f, pennyNames, pool);
    last = { catalog, pennyNames, pool, rest, words, result };
    return result;
  };
}
