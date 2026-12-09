/**
 * Cards laid out the old client's way (CardsList): with piles, one column per category, the cards stacked so each
 * one's title shows, under a "<count> <category>" label; without, a plain wrapping row.
 */
import type { ReactNode } from 'react';
import { cardHeight as heightOf } from './cardGeometry';
import { RichText } from './RichText';
import type { Pile } from './cardSort';

/** how much of each stacked card shows: about its title bar */
const STACK_SHOW = 0.15;

export function CardPiles<T>({
  piles,
  keyOf,
  cardWidth,
  renderCard,
  empty,
}: {
  piles: Pile<T>[];
  keyOf: (item: T) => string;
  cardWidth: number;
  renderCard: (item: T) => ReactNode;
  empty?: ReactNode;
}) {
  const cardHeight = heightOf(cardWidth);
  if (!piles.length) return <>{empty ?? null}</>;
  if (piles.length === 1 && !piles[0]!.category) {
    return (
      <div className="flex flex-wrap gap-2">
        {piles[0]!.cards.map((item) => (
          <div key={keyOf(item)} style={{ width: cardWidth, height: cardHeight }}>
            {renderCard(item)}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2.5">
      {piles.map((pile, i) => (
        <div key={`${pile.category}-${i}`} className="shrink-0" style={{ width: cardWidth }}>
          <div className="mb-1.5 flex h-5 items-center gap-1 truncate text-xs text-fg-2">
            <span className="tabular font-semibold text-fg">{pile.cards.length}</span>
            <span className="min-w-0 truncate">
              <RichText text={pile.category} />
            </span>
          </div>
          <div
            className="relative"
            style={{ height: cardHeight + (pile.cards.length - 1) * cardHeight * STACK_SHOW }}
          >
            {pile.cards.map((item, row) => (
              <div
                key={keyOf(item)}
                className="absolute left-0"
                style={{ top: row * cardHeight * STACK_SHOW, width: cardWidth, height: cardHeight }}
              >
                {renderCard(item)}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
