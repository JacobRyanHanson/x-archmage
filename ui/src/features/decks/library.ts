/**
 * The deck library: XMage .dck files in the bridge's deck folder. A deck is sent to the server as DeckCardLists,
 * made by the engine's own importer (docs/spec/client-behavior.md §3.5).
 */
import { useEffect, useState } from 'react';
import { bridgeApi, cards } from '@/bridge/client';
import type { DeckCardLists } from '@/bridge/types';

/** what DeckImporter gives for no file or an unknown one: an empty deck (not null) */
export const EMPTY_DECK = { name: '', author: '', cards: [], sideboard: [] } as unknown as DeckCardLists;

/** what the engine's DeckImporter reads, by extension (getDeckImporter); XMage's own .dck first */
export const DECK_FILE_EXTENSIONS = [
  'dck',
  'dec',
  'mwdeck',
  'txt',
  'dek',
  'cod',
  'o8d',
  'json',
  'draft',
  'mtga',
];
/** a file input's accept list for them: the OS file dialog shows only these (and its own "All files") */
const DOTTED = DECK_FILE_EXTENSIONS.map((x) => `.${x}`);
export const DECK_FILE_ACCEPT = DOTTED.join(',');

/** what importDeck gives: `converted` when a .dck was read as a deck list (a Forge .dck, a plain list) */
export interface ImportedDeck {
  deck: DeckCardLists;
  errors: string;
  converted?: boolean;
}

/** whether the engine can read a file by its name (it picks the importer by extension, any case) */
export function isDeckFile(name: string): boolean {
  const dot = name.lastIndexOf('.');
  return dot > 0 && DECK_FILE_EXTENSIONS.includes(name.slice(dot + 1).toLowerCase());
}

/** a deck file (its text, when already read) by the engine's importer for its extension; any other is refused */
export async function readDeckFile(file: File, text?: string): Promise<ImportedDeck> {
  if (!isDeckFile(file.name))
    throw new Error(`Not a deck file the engine can read: use ${DOTTED.join(', ')}`);
  return cards<ImportedDeck>('importDeck', file.name, text ?? (await file.text()));
}

/** the deck at a library path, or the empty deck when there is none */
export async function deckAt(path: string | null): Promise<DeckCardLists> {
  if (!path) return EMPTY_DECK;
  try {
    const loaded = await bridgeApi<{ deck: DeckCardLists | null }>('loadDeck', path);
    return loaded.deck ?? EMPTY_DECK;
  } catch {
    return EMPTY_DECK;
  }
}

/**
 * Imports a deck file from disk (any format the engine reads) into the library; returns its path. An XMage .dck file
 * is kept as it is (its layout and comments too, so it goes back to XMage unchanged); any other format is saved as
 * a .dck.
 */
export async function importDeckFile(file: File): Promise<string> {
  const text = await file.text();
  const result = await readDeckFile(file, text);
  if (!result.deck?.cards?.length && result.errors) throw new Error(result.errors);
  const name = file.name.replace(/\.[^.]+$/, '');
  // a .dck the engine read as a list (a Forge .dck, a plain list) is saved as XMage's own .dck
  return /\.dck$/i.test(file.name) && !result.converted
    ? bridgeApi<string>('saveDeckFile', name, text)
    : bridgeApi<string>('saveDeck', name, result.deck);
}

let cache: string[] | null = null;
let seeded = false;
const listeners = new Set<(decks: string[]) => void>();

/** the library's deck paths, refreshed on mount and after an import */
export function useDeckLibrary(): [string[] | null, () => void] {
  const [decks, setDecks] = useState(cache);
  useEffect(() => {
    listeners.add(setDecks);
    void refreshDecks();
    return () => void listeners.delete(setDecks);
  }, []);
  return [decks, () => void refreshDecks()];
}

/** the previews' library (the bridge isn't there to list one) */
export function seedDecks(paths: string[]): void {
  cache = paths;
  seeded = true;
}

export async function refreshDecks(): Promise<void> {
  if (seeded) return;
  try {
    cache = await bridgeApi<string[]>('listDecks');
  } catch {
    cache ??= [];
  }
  for (const listener of listeners) listener(cache);
}
