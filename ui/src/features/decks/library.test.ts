import { describe, expect, it } from 'vitest';
import { DECK_FILE_ACCEPT, isDeckFile } from './library';

describe('deck files', () => {
  it('offers .dck first, then the other formats the engine imports', () => {
    expect(DECK_FILE_ACCEPT.startsWith('.dck,')).toBe(true);
    expect(DECK_FILE_ACCEPT).toContain('.mwdeck');
  });
  it('reads a file the engine has an importer for, in any case', () => {
    expect(isDeckFile('Atraxa.dck')).toBe(true);
    expect(isDeckFile('C:\\decks\\Burn.DCK')).toBe(true);
    expect(isDeckFile('list.mwDeck')).toBe(true);
    expect(isDeckFile('list.txt')).toBe(true);
    expect(isDeckFile('deck.csv')).toBe(false);
    expect(isDeckFile('dck')).toBe(false);
  });
});
