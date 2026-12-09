/**
 * Cards laid out in their sort's groups (the old client's CardsList, its piles reworked): a section per group under
 * a heading that divides it from the next and stays pinned while the section scrolls by (SectionHeader). Stacked,
 * the section's cards overlap in columns across its width, each one's title showing, in order down each column;
 * not stacked, they sit side by side and wrap. A single unnamed group (no sort) has no heading.
 *
 * Only the cards in or near the scrolling area's view are drawn, so the whole catalogue (~95,000 cards) lays out as
 * quickly as a booster: every place is computed, not measured, and the view is re-read on scroll and resize.
 */
import { memo, type ReactNode, useLayoutEffect, useState } from 'react';
import { cardHeight as heightOf } from './cardGeometry';
import type { Pile } from './cardSort';
import { SECTION_HEADER, SectionHeader } from './SectionHeader';

/** how much of each stacked card shows: about its title bar */
const STACK_SHOW = 0.15;
/** px between cards side by side and between columns (gap-2) */
const GRID_GAP = 8;
/** px between a section's cards and the next section's heading */
const SECTION_GAP = 20;
/** room above a section's cards for a selected card's outline, which the pinned heading would cover */
const OUTLINE_ROOM = 4;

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
  stacked,
  keyOf,
  cardWidth,
  renderCard,
  empty,
}: {
  /** the sort's groups (sortIntoPiles with piles on) */
  piles: Pile<T>[];
  /** each group a pile of overlapping cards, or a section of cards side by side */
  stacked: boolean;
  keyOf: (item: T) => string;
  cardWidth: number;
  renderCard: (item: T) => ReactNode;
  empty?: ReactNode;
}) {
  // a state, not a ref: the sections and the piles are different elements, and the view follows whichever shows
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const view = useView(root);
  const cardHeight = heightOf(cardWidth);
  if (!piles.length) return <>{empty ?? null}</>;
  const render = renderCard as (item: unknown) => ReactNode;

  // as many columns as fit; stacked, a section's cards fill them top to bottom, one column after another
  const columns = Math.max(1, Math.floor((view.width + GRID_GAP) / (cardWidth + GRID_GAP)));
  const step = stacked ? cardHeight * STACK_SHOW : cardHeight + GRID_GAP;
  const headed = piles.length > 1 || !!piles[0]!.category;
  const sections: { pile: Pile<T>; cardsTop: number; cardsHeight: number; perColumn: number }[] = [];
  let height = 0;
  for (const pile of piles) {
    const cardsTop = height + (headed ? SECTION_HEADER : 0) + OUTLINE_ROOM;
    const n = pile.cards.length;
    const perColumn = Math.ceil(n / columns);
    const cardsHeight = stacked
      ? cardHeight + (perColumn - 1) * step
      : Math.ceil(n / columns) * step - GRID_GAP;
    sections.push({ pile, cardsTop, cardsHeight, perColumn });
    height = cardsTop + cardsHeight + SECTION_GAP;
  }

  /** the cards of a section near the view, with their places in it */
  const near = (pile: Pile<T>, cardsTop: number, perColumn: number) => {
    const placed: { item: T; left: number; top: number }[] = [];
    const n = pile.cards.length;
    if (stacked) {
      // a card shows from its own top to the next one's, the last whole: drawn when that reaches the view
      const first = Math.max(0, Math.floor((view.top - cardsTop - cardHeight) / step));
      const last = Math.min(perColumn - 1, Math.ceil((view.bottom - cardsTop) / step));
      for (let column = 0; column < columns; column++) {
        for (let row = first; row <= last; row++) {
          const at = column * perColumn + row;
          if (at >= n) break;
          placed.push({ item: pile.cards[at]!, left: column * (cardWidth + GRID_GAP), top: row * step });
        }
      }
    } else {
      const first = Math.max(0, Math.floor((view.top - cardsTop) / step));
      const last = Math.ceil((view.bottom - cardsTop) / step);
      for (let at = first * columns; at < Math.min(n, last * columns); at++) {
        placed.push({
          item: pile.cards[at]!,
          left: (at % columns) * (cardWidth + GRID_GAP),
          top: Math.floor(at / columns) * step,
        });
      }
    }
    return placed;
  };

  return (
    <div ref={setRoot}>
      {sections.map(({ pile, cardsTop, cardsHeight, perColumn }, n) => {
        const inView = cardsTop + cardsHeight >= view.top && cardsTop - SECTION_HEADER <= view.bottom;
        return (
          // flow-root: the space below its cards stays inside the section rather than collapsing out of it, so
          // the next heading pushes this one out as it arrives, not after a gap
          <section key={pile.category} className="flow-root">
            {headed ? <SectionHeader category={pile.category} count={pile.cards.length} /> : null}
            <div
              className="relative"
              style={{
                height: cardsHeight,
                marginTop: OUTLINE_ROOM,
                marginBottom: n < sections.length - 1 ? SECTION_GAP : 0,
              }}
            >
              {(inView ? near(pile, cardsTop, perColumn) : []).map(({ item, left, top }) => (
                <div
                  key={keyOf(item)}
                  className="absolute"
                  style={{ left, top, width: cardWidth, height: cardHeight }}
                >
                  <Cell item={item} render={render} />
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
