import { CARD_ASPECT } from '@/components/mtg/cardGeometry';

/** the largest card size that fits `n` cards in at most three rows */
export function fitBooster(
  n: number,
  width: number,
  height: number,
  gap = 10,
): { cols: number; card: number } {
  let best = { cols: Math.max(1, n), card: 0 };
  for (let rows = 1; rows <= 3; rows++) {
    const cols = Math.max(1, Math.ceil(n / rows));
    const byWidth = (width - (cols - 1) * gap) / cols;
    const byHeight = ((height - (rows - 1) * gap) / rows) * CARD_ASPECT;
    const card = Math.floor(Math.min(byWidth, byHeight, 250));
    if (card > best.card) best = { cols, card };
  }
  return best;
}
