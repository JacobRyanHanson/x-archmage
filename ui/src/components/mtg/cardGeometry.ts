/**
 * A Magic card's shape, the one place it is defined: 63 × 88 mm with corners of about 3 mm (4.75% of the width,
 * 3.4% of the height). The CSS side (`--card-radius` in styles/index.css) holds the same corners for the game's
 * wrappers; keep the two together.
 */

/** width / height */
export const CARD_ASPECT = 63 / 88;
/** height / width */
export const CARD_RATIO = 88 / 63;

/** a card's height at this width */
export const cardHeight = (width: number) => width * CARD_RATIO;

/** the card's rounded corners, for anything drawn around a card (its shadow, a selection ring) */
export const CARD_ROUNDED = 'rounded-[var(--card-radius)]';
/** the card's proportions and corners, for a box sized by its width alone */
export const CARD_SHAPE = 'aspect-[63/88] rounded-[var(--card-radius)]';
