/**
 * The deck library: XMage .dck files in the bridge's deck folder. A deck is sent to the server as DeckCardLists,
 * made by the engine's own importer (docs/spec/client-behavior.md §3.5).
 */
import { useEffect, useState } from 'react';
import { bridgeApi, cards } from '@/bridge/client';
import type { DeckCardLists } from '@/bridge/types';

/** what DeckImporter gives for no file or an unknown one: an empty deck (not null) */
export const EMPTY_DECK = { name: '', author: '', cards: [], sideboard: [] } as unknown as DeckCardLists;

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
  const result = await cards<{ deck: DeckCardLists; errors: string }>('importDeck', file.name, text);
  if (!result.deck?.cards?.length && result.errors) throw new Error(result.errors);
  const name = file.name.replace(/\.[^.]+$/, '');
  return /\.dck$/i.test(file.name)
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
