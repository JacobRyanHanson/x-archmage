/**
 * Fetching and unpacking the catalog (the bridge sends it column-oriented: the column names, then one array per
 * printing) and building its search index. Runs in catalog.worker.ts, off the main thread, or on it when there are
 * no workers (tests); the worker hands the cards over in chunks (catalogChunks).
 */
import type { CatalogCard, CatalogColumn } from './catalog';
import { packIndex, type PackedIndex } from './catalogIndex';

export interface CatalogData {
  version: number;
  cards: CatalogCard[];
  index: PackedIndex;
}

export async function fetchCatalog(): Promise<CatalogData> {
  const response = await fetch('/api/catalog');
  if (!response.ok) throw new Error(`catalog: HTTP ${response.status}`);
  const data = (await response.json()) as { version: number; columns: string[]; rows: unknown[][] };
  const index = data.columns.map((column) => column as CatalogColumn);
  const cards = data.rows.map((row) => {
    const card = {} as Record<string, unknown>;
    index.forEach((column, i) => (card[column] = row[i]));
    // a split card's halves both give their type (Instant // Instant: "Instant, Instant"): each type once
    if (Array.isArray(card.types)) card.types = [...new Set(card.types as string[])];
    return card as unknown as CatalogCard;
  });
  return { version: data.version, cards, index: packIndex(cards) };
}

/** a run of cards with their search index: `refs` point into every text sent so far, `texts` are the new ones */
export interface CatalogChunk {
  cards: CatalogCard[];
  texts: string[];
  refs: Uint32Array;
}

/** what the worker sends: the cards chunk by chunk, then the version (or what went wrong) */
export type CatalogMessage =
  | { type: 'chunk'; chunk: CatalogChunk }
  | { type: 'done'; version: number }
  | { type: 'error'; error: string };

/**
 * The catalog in pieces small enough to take in between frames: unpacking a message costs the main thread about as
 * much as parsing its JSON would, so the whole catalog in one message would hold up the screen just the same.
 */
export function* catalogChunks({ cards, index }: CatalogData, size = 4000): Generator<CatalogChunk> {
  let sent = 0;
  for (let from = 0; from < cards.length; from += size) {
    const to = Math.min(cards.length, from + size);
    const refs = index.refs.slice(from * 3, to * 3);
    // texts are numbered in the order the cards first use them, so this chunk's new ones come next
    const upTo = refs.reduce((most, ref) => Math.max(most, ref + 1), sent);
    yield { cards: cards.slice(from, to), texts: index.texts.slice(sent, upTo), refs };
    sent = upTo;
  }
}
