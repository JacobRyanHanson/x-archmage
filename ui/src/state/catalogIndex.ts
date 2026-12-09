/**
 * The card search's text index: each card's names, rules and sub/supertypes as one lowercase haystack apiece, so a
 * search only runs `includes` over them. Built off the main thread with the catalog (catalog.worker.ts) and sent over
 * packed; cards made later (opened boosters' copies) are indexed here on demand.
 */
import type { CatalogCard } from './catalog';

/**
 * hasAll's text (cardSearch), made once per card: just the lowercase half. The tokens are lowercase, so whatever they
 * find in the original half they find in the lowercase one too; only a token with "@" could tell the difference (by
 * matching across the halves), and such a search takes the slow path.
 */
export interface Haystack {
  names: string;
  rules: string;
  types: string;
}

/** the names a card answers to: its full name (with the other face or the adventure), and the other face alone */
export function cardNames(card: CatalogCard): string[] {
  const full = card.otherSide && card.layout !== 'flip' ? `${card.name} // ${card.otherSide}` : card.name;
  return card.otherSide ? [full, card.otherSide] : [full];
}

/** a card's three texts, before lowercasing */
export const cardTexts = (card: CatalogCard): [names: string, rules: string, types: string] => [
  cardNames(card).join('@'),
  card.rules.join('@'),
  [...card.subtypes, ...card.supertypes].join('@'),
];

/** reprints share their texts, so each distinct text is lowercased (and kept) once */
function lowercaser(): (text: string) => string {
  const seen = new Map<string, string>();
  return (text) => {
    let hay = seen.get(text);
    if (hay === undefined) {
      hay = `${text}@${text.replace(/, /g, ' ')}`.toLowerCase();
      seen.set(text, hay);
    }
    return hay;
  };
}

const haystacks = new WeakMap<CatalogCard, Haystack>();

export const haystackOf = (card: CatalogCard): Haystack | undefined => haystacks.get(card);

/** builds the missing haystacks here */
export function indexCards(cards: CatalogCard[]): void {
  const lower = lowercaser();
  for (const card of cards) {
    if (haystacks.has(card)) continue;
    const [names, rules, types] = cardTexts(card);
    haystacks.set(card, { names: lower(names), rules: lower(rules), types: lower(types) });
  }
}

/** every card's haystacks as indexes into one list of distinct texts (three per card), to send between threads */
export interface PackedIndex {
  texts: string[];
  refs: Uint32Array;
}

export function packIndex(cards: CatalogCard[]): PackedIndex {
  const lower = lowercaser();
  const texts: string[] = [];
  const at = new Map<string, number>();
  const refs = new Uint32Array(cards.length * 3);
  cards.forEach((card, i) =>
    cardTexts(card).forEach((text, j) => {
      const hay = lower(text);
      let n = at.get(hay);
      if (n === undefined) {
        n = texts.push(hay) - 1;
        at.set(hay, n);
      }
      refs[i * 3 + j] = n;
    }),
  );
  return { texts, refs };
}

/** takes over the haystacks packIndex made for these cards (the same cards, in the same order) */
export function adoptIndex(cards: CatalogCard[], { texts, refs }: PackedIndex): void {
  cards.forEach((card, i) =>
    haystacks.set(card, {
      names: texts[refs[i * 3]!]!,
      rules: texts[refs[i * 3 + 1]!]!,
      types: texts[refs[i * 3 + 2]!]!,
    }),
  );
}
