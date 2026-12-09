import { describe, expect, it } from 'vitest';
import type { GameView, PermanentView } from '@/bridge/types';
import { previewGame } from '@/features/preview/fixtures';
import { gameSounds } from './gameSounds';

const base = () => previewGame().game!;
const withBattlefield = (
  g: GameView,
  battlefield: Record<string, PermanentView>,
  combat = g.combat,
): GameView => ({
  ...g,
  combat,
  players: g.players.map((p, i) => (i === 0 ? { ...p, battlefield } : { ...p, battlefield: {} })),
});
const perm = (id: string, types: string[], extra: Partial<PermanentView> = {}) =>
  ({ id, cardTypes: types, tapped: false, phasedIn: true, ...extra }) as unknown as PermanentView;

describe('gameSounds (CombatManager, CardPanel, BattlefieldPanel)', () => {
  const empty = withBattlefield(base(), {}, []);

  it('says nothing when nothing changed', () => {
    const g = withBattlefield(base(), { a: perm('a', ['CREATURE']) }, []);
    expect(gameSounds(g, g)).toEqual([]);
  });

  it('artifact entering wins over a creature, a creature over a land', () => {
    const next = withBattlefield(
      base(),
      { a: perm('a', ['ARTIFACT', 'CREATURE']), c: perm('c', ['CREATURE']) },
      [],
    );
    expect(gameSounds(empty, next)).toEqual(['addArtifact']);
    expect(
      gameSounds(empty, withBattlefield(base(), { c: perm('c', ['CREATURE']), l: perm('l', ['LAND']) }, [])),
    ).toEqual(['summon']);
    expect(gameSounds(empty, withBattlefield(base(), { l: perm('l', ['LAND']) }, []))).toEqual([
      'addPermanent',
    ]);
  });

  it('taps only what was already there; a creature leaving or phasing out dies', () => {
    const before = withBattlefield(base(), { c: perm('c', ['CREATURE']), l: perm('l', ['LAND']) }, []);
    const tapped = withBattlefield(
      base(),
      { c: perm('c', ['CREATURE']), l: perm('l', ['LAND'], { tapped: true }) },
      [],
    );
    expect(gameSounds(before, tapped)).toEqual(['tap']);
    expect(gameSounds(before, withBattlefield(base(), { l: perm('l', ['LAND']) }, []))).toEqual(['died']);
    const phased = withBattlefield(
      base(),
      { c: perm('c', ['CREATURE'], { phasedIn: false }), l: perm('l', ['LAND']) },
      [],
    );
    expect(gameSounds(before, phased)).toEqual(['died']);
  });

  it('attack and block when their counts grow; an empty combat starts again from zero', () => {
    const one = [{ attackers: { a: {} }, blockers: {} }] as unknown as GameView['combat'];
    const blocked = [{ attackers: { a: {} }, blockers: { b: {} } }] as unknown as GameView['combat'];
    const a = withBattlefield(base(), {}, one);
    expect(gameSounds(empty, a)).toEqual(['attack']);
    expect(gameSounds(a, a)).toEqual([]);
    expect(gameSounds(a, withBattlefield(base(), {}, blocked))).toEqual(['block']);
    expect(gameSounds(withBattlefield(base(), {}, blocked), a)).toEqual([]);
  });
});
