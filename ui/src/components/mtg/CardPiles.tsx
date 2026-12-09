/**
 * Cards laid out the old client's way (CardsList): with piles, one column per category, the cards stacked so each
 * one's title shows, under a "<count> <category>" label, the piles packed into as many columns as fit; without, a plain wrapping grid.
 *
 * Only the cards in or near the scrolling area's view are drawn, so the whole catalogue (~95,000 cards) lays out as
 * quickly as a booster: every place is computed, not measured, and the view is re-read on scroll and resize.
 */
import { memo, type ReactNode, useLayoutEffect, useState } from 'react';
import { cardHeight as heightOf } from './cardGeometry';
import type { Pile } from './cardSort';
import { Tooltip } from '@/components/ui/primitives';
import { RichText } from './RichText';

/** how much of each stacked card shows: about its title bar */
const STACK_SHOW = 0.15;
/** px between cards in the grid (gap-2) and between piles (gap-2.5) */
const GRID_GAP = 8;
const PILE_GAP = 10;
/** px between a pile and the next one under it */
const PILE_STACK_GAP = 16;
/** the pile's "<count> <category>" label: h-5 and mb-1.5 */
const LABEL = 26;

/** the nearest ancestor that scrolls vertically */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  for (let at = el.parentElement; at; at = at.parentElement) {
    const { overflowY } = getComputedStyle(at);
    if (overflowY === 'auto' || overflowY === 'scroll') return at;
  }
  return null;
}

/** the part of `root` (in its own px, from its top) the scrolling area shows, and a margin; its width */
function useView(el: HTMLDivElement | null) {
  const [view, setView] = useState({ top: 0, bottom: 2000, width: 0 });
  useLayoutEffect(() => {
    if (!el) return;
    const scroller = scrollerOf(el);
    let frame = 0;
    const read = () => {
      frame = 0;
      const r = el.getBoundingClientRect();
      const s = scroller?.getBoundingClientRect() ?? { top: 0, bottom: window.innerHeight };
      // drawn ahead: half a view (at most 300px) each way, so a scroll finds the next cards already there
      const extra = Math.min((s.bottom - s.top) / 2, 300);
      const next = {
        top: Math.floor((s.top - r.top - extra) / 100) * 100,
        bottom: Math.ceil((s.bottom - r.top + extra) / 100) * 100,
        width: el.clientWidth,
      };
      // rounded to 100px, so a scroll redraws only when the cards in reach change
      setView((v) => (v.top === next.top && v.bottom === next.bottom && v.width === next.width ? v : next));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    read();
    const target = scroller ?? window;
    target.addEventListener('scroll', schedule, { passive: true });
    const observer = new ResizeObserver(schedule);
    observer.observe(el);
    if (scroller) observer.observe(scroller);
    return () => {
      cancelAnimationFrame(frame);
      target.removeEventListener('scroll', schedule);
      observer.disconnect();
    };
  }, [el]);
  return view;
}

/**
 * One card's content: drawn again only when its card or the render function changes, not when a scroll moves
 * the window of drawn cards (the parent's render function stays the same while it scrolls)
 */
const Cell = memo(function Cell({ item, render }: { item: unknown; render: (item: unknown) => ReactNode }) {
  return <>{render(item)}</>;
});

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
  // a state, not a ref: the plain grid and the piles are different elements, and the view follows whichever shows
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const view = useView(root);
  const cardHeight = heightOf(cardWidth);
  if (!piles.length) return <>{empty ?? null}</>;

  if (piles.length === 1 && !piles[0]!.category) {
    const cards = piles[0]!.cards;
    const perRow = Math.max(1, Math.floor((view.width + GRID_GAP) / (cardWidth + GRID_GAP)));
    const step = cardHeight + GRID_GAP;
    const firstRow = Math.max(0, Math.floor(view.top / step));
    const lastRow = Math.ceil(view.bottom / step);
    const shown = cards.slice(firstRow * perRow, lastRow * perRow);
    return (
      <div
        ref={setRoot}
        className="relative"
        style={{ height: Math.ceil(cards.length / perRow) * step - GRID_GAP }}
      >
        {shown.map((item, i) => {
          const at = firstRow * perRow + i;
          return (
            <div
              key={keyOf(item)}
              className="absolute"
              style={{
                left: (at % perRow) * (cardWidth + GRID_GAP),
                top: Math.floor(at / perRow) * step,
                width: cardWidth,
                height: cardHeight,
              }}
            >
              <Cell item={item} render={renderCard as (item: unknown) => ReactNode} />
            </div>
          );
        })}
      </div>
    );
  }

  // as many columns as fit; the first piles side by side, each one after under the column that ends highest, so a
  // huge pile (41,000 creatures) doesn't push the rest out of reach. Only the piles and cards in view are drawn.
  const step = cardHeight * STACK_SHOW;
  const columns = Math.max(1, Math.floor((view.width + PILE_GAP) / (cardWidth + PILE_GAP)));
  const bottoms = new Array<number>(Math.min(columns, piles.length)).fill(0);
  const placed = piles.map((pile) => {
    const column = bottoms.indexOf(Math.min(...bottoms));
    const top = bottoms[column]!;
    const bottom = top + LABEL + cardHeight + (pile.cards.length - 1) * step;
    bottoms[column] = bottom + PILE_STACK_GAP;
    return { pile, left: column * (cardWidth + PILE_GAP), top, bottom };
  });
  return (
    <div ref={setRoot} className="relative" style={{ height: Math.max(...bottoms) - PILE_STACK_GAP }}>
      {placed.map(({ pile, left, top, bottom }) => {
        if (bottom < view.top || top > view.bottom) return null;
        // a card shows from its own top to the next card's top, the last one whole: drawn when that reaches the view
        const firstRow = Math.max(0, Math.floor((view.top - top - LABEL - cardHeight) / step));
        const lastRow = Math.ceil((view.bottom - top - LABEL) / step);
        return (
          <div key={pile.category} className="absolute" style={{ left, top, width: cardWidth }}>
            <div className="mb-1.5 flex h-5 items-center gap-1 text-xs text-fg-2">
              <span className="tabular font-semibold text-fg">{pile.cards.length}</span>
              {/* a long category ("Artifact, Creature") cut off, whole on hover */}
              <Tooltip whenTruncated content={<RichText text={pile.category} />}>
                <span className="min-w-0 truncate">
                  <RichText text={pile.category} />
                </span>
              </Tooltip>
            </div>
            <div className="relative" style={{ height: cardHeight + (pile.cards.length - 1) * step }}>
              {pile.cards.slice(firstRow, lastRow + 1).map((item, j) => (
                <div
                  key={keyOf(item)}
                  className="absolute left-0"
                  style={{ top: (firstRow + j) * step, width: cardWidth, height: cardHeight }}
                >
                  <Cell item={item} render={renderCard as (item: unknown) => ReactNode} />
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
