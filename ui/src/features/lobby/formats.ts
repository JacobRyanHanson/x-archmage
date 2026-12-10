/**
 * The server's game and tournament types, as the New table and New tournament dialogs offer them: a format (or event)
 * and how many play (or how they are paired). "Commander Free For All" is Commander, free-for-all; "Booster Draft
 * Swiss (Cube)" is a cube draft, Swiss. A type the server adds that fits no pattern is a format of its own.
 */

export type Seating = 'duel' | 'ffa';
export type Pairing = 'swiss' | 'elimination';

const SEATING = /^(.*?)\s*(Two Player Duel|Free For All|Duel)$/;

/** "Brawl Two Player Duel" → Brawl, duel; "Two Player Duel" → Classic, duel; "Freeform Unlimited Commander" → itself */
export function splitGameType(name: string): { format: string; seating: Seating | null } {
  const m = SEATING.exec(name);
  if (!m) return { format: name, seating: null };
  return { format: m[1] || CLASSIC, seating: m[2] === 'Free For All' ? 'ffa' : 'duel' };
}

/** the format of the plain "Two Player Duel" and "Free For All": the normal rules */
export const CLASSIC = 'Classic';

export interface Format {
  format: string;
  /** the game type for each seating it has; `only` for a type that names none */
  types: Partial<Record<Seating | 'only', string>>;
}

/** the formats in the server's own order (of their first type) */
export function formatsOf(typeNames: readonly string[]): Format[] {
  const out: Format[] = [];
  for (const name of typeNames) {
    const { format, seating } = splitGameType(name);
    let f = out.find((x) => x.format === format);
    if (!f) out.push((f = { format, types: {} }));
    f.types[seating ?? 'only'] ??= name;
  }
  return out;
}

/** the game type for a format and seating: that seating if it has it, else its other one */
export function gameTypeFor(f: Format, seating: Seating): string {
  return f.types[seating] ?? f.types.only ?? f.types.duel ?? f.types.ffa ?? '';
}

/** the formats shown as tiles, in this order, with a word on each; the rest are under "More" */
export const FORMAT_TILES: { format: string; label: string; note: string }[] = [
  { format: CLASSIC, label: 'Classic', note: 'Normal rules, 20 life' },
  { format: 'Commander', label: 'Commander', note: '100 singleton, 40 life' },
  { format: 'Brawl', label: 'Brawl', note: 'Standard-legal commander' },
  { format: 'Oathbreaker', label: 'Oathbreaker', note: 'Planeswalker + signature spell' },
  { format: 'Tiny Leaders', label: 'Tiny Leaders', note: '50 cards, mana value ≤ 3' },
  { format: 'Momir Basic', label: 'Momir Basic', note: 'Basic lands + Momir' },
  { format: 'Freeform Commander', label: 'Freeform', note: 'Commander with any cards' },
];

const PAIRING = /^(.*?)\s+(Elimination|Swiss)(\s*\(.*\))?$/;

/** "Booster Draft Swiss (Cube)" → event "Booster Draft (Cube)", Swiss */
export function splitTournamentType(name: string): { event: string; pairing: Pairing | null } {
  const m = PAIRING.exec(name);
  if (!m) return { event: name, pairing: null };
  return { event: `${m[1]}${m[3] ?? ''}`, pairing: m[2] === 'Swiss' ? 'swiss' : 'elimination' };
}

export interface TournamentEvent {
  event: string;
  types: Partial<Record<Pairing | 'only', string>>;
}

export function eventsOf(typeNames: readonly string[]): TournamentEvent[] {
  const out: TournamentEvent[] = [];
  for (const name of typeNames) {
    const { event, pairing } = splitTournamentType(name);
    let e = out.find((x) => x.event === event);
    if (!e) out.push((e = { event, types: {} }));
    e.types[pairing ?? 'only'] ??= name;
  }
  return out;
}

export function tournamentTypeFor(e: TournamentEvent, pairing: Pairing): string {
  return e.types[pairing] ?? e.types.only ?? e.types.swiss ?? e.types.elimination ?? '';
}

export const EVENT_TILES: { event: string; label: string; note: string }[] = [
  { event: 'Booster Draft', label: 'Booster draft', note: 'Pick from packs passed around' },
  { event: 'Sealed', label: 'Sealed', note: 'Build from your own packs' },
  { event: 'Booster Draft (Cube)', label: 'Cube draft', note: 'Draft a curated list' },
  { event: 'Jumpstart', label: 'Jumpstart', note: 'Two half-decks, shuffle up' },
  { event: 'Constructed', label: 'Constructed', note: 'Bring your own deck' },
];

/**
 * The life and hand size a game starts with when the table sets none: each game type's own (its *Match class), by
 * the deck type where that changes it. A type not known here: 20 and 7, the rules' own.
 */
export function startingDefaults(gameType: string, deckType: string): { life: number; hand: number } {
  const { format, seating } = splitGameType(gameType);
  const hand = format === 'Custom Pillar of the Paruns' ? 6 : 7;
  const life = (() => {
    switch (format) {
      case 'Commander':
        if (seating === 'duel') {
          if (deckType === 'Variant Magic - Duel Commander') return 20;
          if (deckType === 'Variant Magic - MTGO 1v1 Commander') return 30;
          if (deckType === 'Variant Magic - Centurion Commander') return 25;
          return 40;
        }
        return deckType === 'Variant Magic - Duel Commander' ? 30 : 40;
      case 'Penny Dreadful Commander':
        return deckType === 'Variant Magic - Duel Penny Dreadful Commander' ? 30 : 40;
      case 'Freeform Commander':
      case 'Freeform Unlimited Commander':
        return 40;
      case 'Brawl':
        return seating === 'ffa' ? 30 : 25;
      case 'Tiny Leaders':
      case 'Custom Pillar of the Paruns':
        return 25;
      case 'Momir Basic':
        return 24;
      default:
        return 20;
    }
  })();
  return { life, hand };
}
