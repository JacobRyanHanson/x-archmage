/**
 * Icons for Magic's types, which have none of their own: drawn on a 24×24 grid in the outline style of the rest of
 * the app's icons (lucide), each one a list of path outlines.
 */
export type TypeIconPaths = readonly string[];

/** The basic land types (Plains, Island, Swamp, Mountain, Forest): each its landscape. */
export const LAND_TYPE_ICONS: Record<string, TypeIconPaths> = {
  Plains: [
    'M2 15h20',
    'M8 15a4 4 0 0 1 8 0',
    'M12 6v2',
    'm6.3 8.8 1.4 1.4',
    'm17.7 8.8-1.4 1.4',
    'M4 19c1-1 2-1 3 0',
    'M10 20c1.5-1.2 3-1.2 4.5 0',
    'M17 18.5c1-1 2-1 3 0',
  ],
  Island: [
    'M2 20c1.7 0 1.7-1 3.3-1s1.7 1 3.4 1 1.6-1 3.3-1 1.7 1 3.3 1 1.7-1 3.4-1 1.6 1 3.3 1',
    'M5 16.5c2-2.2 4.5-3 7-3s5 .8 7 3',
    'M11 14c0-3.5.6-6.5 2.5-8.5',
    'M13.5 5.5C12 3.8 9.5 3.6 7.5 5',
    'M13.5 5.5c1.5-1.4 4-1.3 5.5.4',
    'M13.5 5.5c.4 1.8-.2 3.5-1.6 4.6',
  ],
  Swamp: [
    'M2 20c1.7 0 1.7-.8 3.3-.8s1.7.8 3.4.8 1.6-.8 3.3-.8 1.7.8 3.3.8 1.7-.8 3.4-.8 1.6.8 3.3.8',
    'M10 17V9',
    'M10 12 6.5 9.5',
    'M6.5 9.5 5.5 6.5',
    'm10 10.5 3-3',
    'M13 7.5h2',
    'M10 9 9 5',
    'M18 17v-6',
    'M17 7a1 1 0 0 1 2 0v3a1 1 0 0 1-2 0Z',
    'M4 17v-3',
  ],
  Mountain: ['m2 20 7-13 4.5 7 2.5-3.5L22 20Z', 'm6.8 11 1.7 1.4 1.6-1.6 1.6 1.5'],
  Forest: [
    'M8 3 3.5 10h2.5L3 14.5h10L10 10h2.5Z',
    'M8 14.5V20',
    'm16.5 7-3.2 5h1.8l-2.1 3.5h7l-2.1-3.5h1.8Z',
    'M16.5 15.5V20',
    'M2 20h20',
  ],
};
