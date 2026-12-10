import { describe, expect, it } from 'vitest';
import {
  CLASSIC,
  eventsOf,
  formatsOf,
  gameTypeFor,
  splitGameType,
  splitTournamentType,
  startingDefaults,
  tournamentTypeFor,
} from './formats';

const GAME_TYPES = [
  'Two Player Duel',
  'Free For All',
  'Commander Two Player Duel',
  'Commander Free For All',
  'Freeform Unlimited Commander',
  'Momir Basic Two Player Duel',
  'Momir Basic Free For All',
  'Custom Pillar of the Paruns Two Player Duel',
];

describe('formats', () => {
  it('splits a game type into its format and seating', () => {
    expect(splitGameType('Two Player Duel')).toEqual({ format: CLASSIC, seating: 'duel' });
    expect(splitGameType('Free For All')).toEqual({ format: CLASSIC, seating: 'ffa' });
    expect(splitGameType('Brawl Free For All')).toEqual({ format: 'Brawl', seating: 'ffa' });
    expect(splitGameType('Freeform Unlimited Commander')).toEqual({
      format: 'Freeform Unlimited Commander',
      seating: null,
    });
  });

  it('groups the server’s game types by format, and finds the type for a seating', () => {
    const formats = formatsOf(GAME_TYPES);
    expect(formats.map((f) => f.format)).toEqual([
      CLASSIC,
      'Commander',
      'Freeform Unlimited Commander',
      'Momir Basic',
      'Custom Pillar of the Paruns',
    ]);
    const commander = formats[1]!;
    expect(gameTypeFor(commander, 'ffa')).toBe('Commander Free For All');
    // a format with one seating gives that one whichever is asked
    expect(gameTypeFor(formats[4]!, 'ffa')).toBe('Custom Pillar of the Paruns Two Player Duel');
    expect(gameTypeFor(formats[2]!, 'duel')).toBe('Freeform Unlimited Commander');
  });

  it('splits a tournament type into its event and pairing', () => {
    expect(splitTournamentType('Booster Draft Swiss (Cube)')).toEqual({
      event: 'Booster Draft (Cube)',
      pairing: 'swiss',
    });
    expect(splitTournamentType('Sealed Elimination')).toEqual({ event: 'Sealed', pairing: 'elimination' });
    const events = eventsOf(['Jumpstart Elimination', 'Jumpstart Swiss', 'Jumpstart Elimination (Custom)']);
    expect(events.map((e) => e.event)).toEqual(['Jumpstart', 'Jumpstart (Custom)']);
    expect(tournamentTypeFor(events[1]!, 'swiss')).toBe('Jumpstart Elimination (Custom)');
  });

  it('knows each game type’s own starting life and hand size (its Match class)', () => {
    expect(startingDefaults('Two Player Duel', 'Constructed - Modern')).toEqual({ life: 20, hand: 7 });
    expect(startingDefaults('Commander Free For All', 'Variant Magic - Commander').life).toBe(40);
    expect(startingDefaults('Commander Two Player Duel', 'Variant Magic - Duel Commander').life).toBe(20);
    expect(startingDefaults('Commander Free For All', 'Variant Magic - Duel Commander').life).toBe(30);
    expect(startingDefaults('Brawl Two Player Duel', 'Variant Magic - Brawl').life).toBe(25);
    expect(startingDefaults('Brawl Free For All', 'Variant Magic - Brawl').life).toBe(30);
    expect(startingDefaults('Momir Basic Free For All', 'Variant Magic - Momir Basic').life).toBe(24);
    expect(startingDefaults('Custom Pillar of the Paruns Two Player Duel', 'x')).toEqual({
      life: 25,
      hand: 6,
    });
  });
});
