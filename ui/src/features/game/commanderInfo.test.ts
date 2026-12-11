import { describe, expect, it } from 'vitest';
import { splitCommanderInfo } from './commanderInfo';

const player = (name: string) => `<font color='#20B2AA'>${name}</font>`;

describe('splitCommanderInfo', () => {
  it('leaves any other card alone', () => {
    expect(splitCommanderInfo(['Flying', '<b>Ward</b> {2}'])).toEqual({
      info: null,
      rules: ['Flying', '<b>Ward</b> {2}'],
    });
  });

  it('takes the commander lines out of the rules, damage most first', () => {
    const { info, rules } = splitCommanderInfo([
      'Flying',
      '<b>Commander</b> 2 times played from the command zone.',
      `<b>Commander</b> did 5 combat damage to player ${player('Black')}.`,
      `<b>Commander</b> did 14 combat damage to player ${player('King')}.`,
    ]);
    expect(rules).toEqual(['Flying']);
    expect(info).toEqual({
      title: 'Commander',
      casts: 2,
      damage: [
        { player: 'King', amount: 14 },
        { player: 'Black', amount: 5 },
      ],
    });
  });

  it('reads a commander not cast yet, and the other titles', () => {
    expect(splitCommanderInfo(['<b>Commander</b>']).info).toEqual({
      title: 'Commander',
      casts: 0,
      damage: [],
    });
    expect(splitCommanderInfo(['<b>Oathbreaker</b> 1 time played from the command zone.']).info?.casts).toBe(
      1,
    );
  });
});
