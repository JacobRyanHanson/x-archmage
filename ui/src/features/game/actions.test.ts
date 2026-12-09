import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: unknown[][] = [];
vi.mock('@/bridge/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/bridge/client')>();
  return { ...real, session: (...args: unknown[]) => (calls.push(args), Promise.resolve(true)) };
});

const { clickIdOf, playerAction, sendManaType, sendUUID } = await import('./actions');

describe('actions send exactly what the old client sent', () => {
  beforeEach(() => (calls.length = 0));

  it('tags PlayerAction data with the Java type the server checks (§4.1)', () => {
    playerAction('g', 'ROLLBACK_TURNS', { int: 2 });
    playerAction('g', 'ADD_PERMISSION_TO_SEE_HAND_CARDS', { uuid: 'u' });
    playerAction('g', 'REQUEST_AUTO_ANSWER_TEXT_YES', { string: 'text' });
    playerAction('g', 'CONCEDE');
    expect(calls).toEqual([
      ['sendPlayerAction', 'ROLLBACK_TURNS', 'g', { $int: 2 }],
      ['sendPlayerAction', 'ADD_PERMISSION_TO_SEE_HAND_CARDS', 'g', { $uuid: 'u' }],
      ['sendPlayerAction', 'REQUEST_AUTO_ANSWER_TEXT_YES', 'g', { $string: 'text' }],
      ['sendPlayerAction', 'CONCEDE', 'g', null],
    ]);
  });

  it('mana pool clicks carry the panel owner id (§6.5)', () => {
    sendManaType('g', 'panel-owner', 'GREEN');
    expect(calls[0]).toEqual(['sendPlayerManaType', 'g', 'panel-owner', 'GREEN']);
  });

  it('abilities send the ability id, everything else the card id (§3)', () => {
    expect(clickIdOf({ id: 'card', isAbility: true, ability: { id: 'ab' } })).toBe('ab');
    expect(clickIdOf({ id: 'card', isAbility: false })).toBe('card');
    sendUUID('g', null);
    expect(calls[0]).toEqual(['sendPlayerUUID', 'g', null]);
  });
});
