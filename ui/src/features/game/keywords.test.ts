import { describe, expect, it } from 'vitest';
import { colorOf, keywordsOf, placedKeywords } from './keywords';

const keys = (rules: string[]) => keywordsOf(rules).map((k) => k.key);

describe('keywordsOf', () => {
  it('reads keyword lines, one or several to a line', () => {
    expect(keys(['Flying', 'Vigilance'])).toEqual(['flying', 'vigilance']);
    expect(keys(['Flying, first strike, lifelink'])).toEqual(['flying', 'first strike', 'lifelink']);
  });
  it('ignores reminder text and markup', () => {
    expect(keys(['Trample <i>(This creature can deal excess combat damage.)</i>'])).toEqual(['trample']);
    expect(keys(['<b>Deathtouch</b>'])).toEqual(['deathtouch']);
  });
  it("doesn't count abilities it only grants or has on a condition", () => {
    expect(keys(['Equipped creature gets +1/+1 and has flying.'])).toEqual([]);
    expect(keys(['As long as you control an Island, Shipwreck Moray has flying.'])).toEqual([]);
    expect(keys(['{1}{R}: Shivan Dragon gets +1/+0 until end of turn.'])).toEqual([]);
  });
  it('keeps what protection and ward are from or cost', () => {
    expect(keywordsOf(['Protection from red'])).toEqual([
      { key: 'protection', text: 'Protection from red', detail: 'red' },
    ]);
    expect(keywordsOf(['Ward {2}'])).toEqual([{ key: 'ward', text: 'Ward {2}', detail: '{2}' }]);
    expect(keywordsOf(['Ward—Pay 3 life.'])[0]).toMatchObject({ key: 'ward', detail: 'Pay 3 life' });
    expect(keywordsOf(['Protection from white, from blue']).map((k) => k.detail)).toEqual(['white', 'blue']);
  });
  it('shows double strike instead of first strike, in a set order', () => {
    expect(keys(['Indestructible', 'First strike', 'Double strike', 'Flying'])).toEqual([
      'flying',
      'double strike',
      'indestructible',
    ]);
  });
  it('names the colour of a protection', () => {
    expect(colorOf('red')).toBe('R');
    expect(colorOf('creatures')).toBeNull();
  });
});

describe('placedKeywords', () => {
  it('puts hexproof, protection and ward in the corner, in that order, and the rest on tags', () => {
    const { corner, tags } = placedKeywords([
      'Ward {2}',
      'Flying, defender',
      'Protection from red',
      'Hexproof',
    ]);
    expect(corner.map((k) => k.key)).toEqual(['hexproof', 'protection', 'ward']);
    expect(tags.map((k) => k.key)).toEqual(['flying', 'defender']);
  });
});

describe('protection from several colours', () => {
  it('reads "and from" as another protection', () => {
    expect(keywordsOf(['Protection from black and from red']).map((k) => k.text)).toEqual([
      'Protection from black',
      'Protection from red',
    ]);
  });
});
