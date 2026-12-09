import { describe, expect, it } from 'vitest';
import { previewGame } from '@/features/preview/fixtures';
import { logActor, withoutActor } from './logActor';

const game = () => previewGame().game!;
const shown = (id: string, message: string, g = game()) => {
  const actor = logActor(id, g, message);
  return `${actor?.name ?? ''} | ${withoutActor(message, actor)}`;
};

describe('log lines always say which player', () => {
  it('keeps a leading player name as the subject, plain or in the server colour tag', () => {
    expect(logActor('t1', game(), 'Archmage draws a card')).toEqual({ name: 'Archmage', via: 'subject' });
    expect(shown('t1', "<font color='#20B2AA'>Mizzix</font> loses 3 life")).toBe('Mizzix | Loses 3 life');
    expect(shown('t1', "Mizzix's Bolt resolves")).toBe("Mizzix | Mizzix's Bolt resolves");
  });

  it('labels a line led by a permanent with its controller', () => {
    expect(shown('t2', 'Snapcaster Mage blocks Tarmogoyf')).toBe('Mizzix | Snapcaster Mage blocks Tarmogoyf');
  });

  it('remembers who cast a spell for its later lines (by object id)', () => {
    const g = game();
    logActor(
      't3',
      g,
      "Mizzix casts <font color='#f00' object_id='bolt-1'>Lightning Bolt</font> targeting Serra Angel",
    );
    expect(
      logActor('t3', g, "<font color='#f00' object_id='bolt-1'>Lightning Bolt</font> deals 3 damage"),
    ).toEqual({
      name: 'Mizzix',
      via: 'owner',
    });
  });

  it('falls back to a player named anywhere, then the active player', () => {
    expect(shown('t4', 'Turn 8 Mizzix (11 - 17)')).toBe('Mizzix | Turn 8 Mizzix (11 - 17)');
    expect(shown('t4', 'Combat damage step')).toBe(`${game().activePlayerName} | Combat damage step`);
  });
});
