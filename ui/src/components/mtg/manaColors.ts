/**
 * The five colours (and colorless) in every spelling the app meets: the mana letter, the name, the ColorView /
 * ObjectColor / mana pool key and the engine's ManaType. In WUBRG order.
 */
export const MANA_COLORS = [
  { letter: 'W', name: 'White', key: 'white', type: 'WHITE' },
  { letter: 'U', name: 'Blue', key: 'blue', type: 'BLUE' },
  { letter: 'B', name: 'Black', key: 'black', type: 'BLACK' },
  { letter: 'R', name: 'Red', key: 'red', type: 'RED' },
  { letter: 'G', name: 'Green', key: 'green', type: 'GREEN' },
] as const;

export const COLORLESS = { letter: 'C', name: 'Colorless', key: 'colorless', type: 'COLORLESS' } as const;

export type ManaColor = (typeof MANA_COLORS)[number] | typeof COLORLESS;
export type ColorLetter = (typeof MANA_COLORS)[number]['letter'];
export type ColorKey = (typeof MANA_COLORS)[number]['key'];

/** 'W', 'U', 'B', 'R', 'G' */
export const WUBRG = MANA_COLORS.map((c) => c.letter);

/** a colour (or colorless) by its letter */
export const MANA_BY_LETTER: Record<string, ManaColor> = Object.fromEntries(
  [...MANA_COLORS, COLORLESS].map((c) => [c.letter, c]),
);

/** the colour flags (ColorView / ObjectColor) of a letter string such as the catalog's "WU" */
export function colorFlags(letters: string): Record<ColorKey, boolean> {
  return Object.fromEntries(MANA_COLORS.map((c) => [c.key, letters.includes(c.letter)])) as Record<
    ColorKey,
    boolean
  >;
}

/** the letters of the colours set in a ColorView / ObjectColor, in WUBRG order */
export function colorLetters(flags: Partial<Record<ColorKey, boolean>>): ColorLetter[] {
  return MANA_COLORS.filter((c) => flags[c.key]).map((c) => c.letter);
}
