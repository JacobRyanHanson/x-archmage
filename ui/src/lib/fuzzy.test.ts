import { describe, expect, it } from 'vitest';
import { fuzzyFilter, fuzzyScore } from './fuzzy';

describe('fuzzy', () => {
  it('matches letters in order, not necessarily together', () => {
    expect(fuzzyScore('mdrn', 'Modern')).not.toBeNull();
    expect(fuzzyScore('nrdm', 'Modern')).toBeNull();
    expect(fuzzyScore('', 'anything')).toBe(0);
  });

  it('needs every word, each anywhere', () => {
    expect(fuzzyScore('ball elv', 'Limited/Elves Ballistic')).not.toBeNull();
    expect(fuzzyScore('ball zzz', 'Limited/Elves Ballistic')).toBeNull();
  });

  it('ranks whole words and word starts first', () => {
    const decks = ['Standard/Mono Red Aggro', 'Modern/Burn', 'Commander/Atraxa', 'Brawl/Mardu'];
    expect(fuzzyFilter(decks, 'mod', (d) => d)[0]).toBe('Modern/Burn');
    expect(fuzzyFilter(decks, 'burn', (d) => d)).toEqual(['Modern/Burn']);
    expect(fuzzyFilter(decks, 'mra', (d) => d)[0]).toBe('Standard/Mono Red Aggro');
  });

  it('keeps the order for an empty query', () => {
    expect(fuzzyFilter(['b', 'a'], '  ', (x) => x)).toEqual(['b', 'a']);
  });
});
