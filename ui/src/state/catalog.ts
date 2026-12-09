/**
 * The local card database as a column-oriented catalog (one row per printing), loaded once from the bridge.
 * Used for deck building/search and to turn the server's SimpleCardView (set + number only) into a full card,
 * as the old client did with CardsViewUtil.convertSimple.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import { catalogChunks, fetchCatalog, type CatalogChunk, type CatalogMessage } from './catalogData';
import { adoptIndex } from './catalogIndex';

export const CATALOG_COLUMNS = [
  'name',
  'set',
  'number',
  'manaCost',
  'manaValue',
  'types',
  'supertypes',
  'subtypes',
  'rules',
  'power',
  'toughness',
  'loyalty',
  'defense',
  'rarity',
  'colors',
  'frameColor',
  'layout',
  'otherSide',
  'className',
] as const;

export type CatalogColumn = (typeof CATALOG_COLUMNS)[number];

export interface CatalogCard {
  name: string;
  set: string;
  number: string;
  /** joined cost symbols, e.g. "{2}{W}{U}" */
  manaCost: string;
  manaValue: number;
  types: string[];
  supertypes: string[];
  subtypes: string[];
  rules: string[];
  power: string | null;
  toughness: string | null;
  loyalty: string | null;
  defense: string | null;
  rarity: string | null;
  colors: string;
  frameColor: string;
  layout: string;
  otherSide: string | null;
  className: string;
}

interface CatalogState {
  status: 'idle' | 'loading' | 'ready' | 'error';
  version: number | null;
  cards: CatalogCard[];
  bySetNumber: Map<string, CatalogCard>;
  load: () => Promise<void>;
}

/** a printing's key: the set code (in capitals) and the collector number */
export const setNumberKey = (set: string, number: string) => `${set.toUpperCase()}|${number}`;

interface Loaded {
  version: number;
  cards: CatalogCard[];
  bySetNumber: Map<string, CatalogCard>;
}

/**
 * The catalog, loaded in a worker so the download's parsing and indexing never hold up the screen; its chunks are
 * taken in (indexed for search, keyed by printing) as they arrive.
 */
async function loadCatalog(): Promise<Loaded> {
  const cards: CatalogCard[] = [];
  const texts: string[] = [];
  const bySetNumber = new Map<string, CatalogCard>();
  const add = (chunk: CatalogChunk) => {
    for (const text of chunk.texts) texts.push(text);
    adoptIndex(chunk.cards, { texts, refs: chunk.refs });
    for (const card of chunk.cards) {
      cards.push(card);
      bySetNumber.set(setNumberKey(card.set, card.number), card);
    }
  };
  if (typeof Worker === 'undefined') {
    const data = await fetchCatalog();
    for (const chunk of catalogChunks(data)) add(chunk);
    return { version: data.version, cards, bySetNumber };
  }
  const worker = new Worker(new URL('./catalog.worker.ts', import.meta.url), { type: 'module' });
  try {
    const version = await new Promise<number>((resolve, reject) => {
      worker.onmessage = ({ data: message }: MessageEvent<CatalogMessage>) => {
        if (message.type === 'chunk') add(message.chunk);
        else if (message.type === 'done') resolve(message.version);
        else reject(new Error(message.error));
      };
      worker.onerror = (e) => reject(new Error(e.message));
      worker.postMessage('load');
    });
    return { version, cards, bySetNumber };
  } finally {
    worker.terminate();
  }
}

export const useCatalog = create<CatalogState>()((set, get) => ({
  status: 'idle',
  version: null,
  cards: [],
  bySetNumber: new Map(),
  load: async () => {
    if (get().status === 'loading' || get().status === 'ready') return;
    set({ status: 'loading' });
    try {
      set({ status: 'ready', ...(await loadCatalog()) });
    } catch {
      set({ status: 'error' });
    }
  },
}));

export function lookupPrinting(set: string, number: string): CatalogCard | undefined {
  return useCatalog.getState().bySetNumber.get(setNumberKey(set, number));
}

/** The catalog's status, loading it first if nobody has yet (`enabled` false: only watch it). */
export function useCatalogReady(enabled = true): CatalogState['status'] {
  const status = useCatalog((s) => s.status);
  useEffect(() => {
    if (enabled && status === 'idle') void useCatalog.getState().load();
  }, [enabled, status]);
  return status;
}
