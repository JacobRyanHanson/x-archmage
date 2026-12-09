/**
 * A card's other face, for looking at only (the upstream client's day/night button): a transforming, modal
 * double-faced or meld card's other side, your own face-down card's real face, or a flip card (Kamigawa) turned
 * upside down. Turning the preview over never changes the card in the game.
 */
import type { CardView } from '@/bridge/types';

/** the other side the server sent with the card (secondCardFace: the back, or the front of a transformed card) */
export const otherFaceOf = (card: CardView): CardView | null => card.secondCardFace ?? null;

/** a flip card has no second face: its other half is the same card turned upside down */
export const flipsUpsideDown = (card: CardView): boolean =>
  !card.secondCardFace && !!card.flipCard && !!card.alternateName;

export const canTurnOver = (card: CardView): boolean => !!card.secondCardFace || flipsUpsideDown(card);

/** the name on the other side */
export function otherFaceName(card: CardView): string {
  const other = otherFaceOf(card);
  return other ? other.displayName || other.name : (card.alternateName ?? '');
}

/** the Flip button by a card preview, in the game and the deck editor: drawn like the preview's text panel */
export const FLIP_PILL =
  'flex h-8 items-center gap-2 rounded-lg bg-bg-1 px-4 text-xs font-semibold text-fg shadow-[inset_0_0_0_1px_var(--color-line),0_12px_32px_rgb(0_0_0/0.55)]';
