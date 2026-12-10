/**
 * The hand as one straight, level row, overlapping only when it has to. Playable cards glow gold.
 * Hovering raises and enlarges a card while its neighbours slide aside; all motion is spring-based
 * so it never snaps. Other visible hands (controlled players, granted views) are tabs (§2.2 step 1).
 */
import clsx from 'clsx';
import { animate, AnimatePresence, motion, useMotionValue } from 'motion/react';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CardView, GameView } from '@/bridge/types';
import { CARD_ASPECT, CARD_ROUNDED, cardHeight as heightOf } from '@/components/mtg/cardGeometry';
import { cardFromSimple } from '@/components/mtg/simpleCard';
import { useCatalogReady } from '@/state/catalog';
import { usePrefs } from '@/state/prefs';
import { clickHandler, pinHandler, useInspectHover } from './cardInput';
import { HandCard } from './cards';
import { handsOf, type Highlighting } from './model';
import { observeSize } from './resize';
import { useTable } from './table-store';

const MAX_CARD_WIDTH = 132;
const MIN_CARD_WIDTH = 84;
const TOP_PAD = 14;
/** how far a hovered card rises and how much it grows */
const LIFT = 46;
const LIFT_SCALE = 1.14;
/** glow + focus ring room below the cards */
const BOTTOM_ROOM = 12;
/** collapsed: the hand area's height, and where the card tops start in it */
export const COLLAPSED_HEIGHT = 46;
const COLLAPSED_TOP = 8;
/** collapsed: a hovered card rises until its bottom edge is this far above the window's */
const COLLAPSED_RAISE_GAP = 10;

/** The open hand's height: 21% of the window, between 150 and 212 px, cut to a whole pixel. */
const HAND_HEIGHT = { min: 150, vh: 21, max: 212 };
/** as CSS, for the hand's area (GameScreen) */
export const HAND_HEIGHT_CSS = `round(down, clamp(${HAND_HEIGHT.min}px, ${HAND_HEIGHT.vh}vh, ${HAND_HEIGHT.max}px), 1px)`;
/** the same in px: collapsed cards keep the size the open hand would give them */
const openHandHeight = () =>
  Math.floor(
    Math.min(HAND_HEIGHT.max, Math.max(HAND_HEIGHT.min, (window.innerHeight * HAND_HEIGHT.vh) / 100)),
  );

export function Hand({
  gameId,
  game,
  isPlayer,
  hl,
  collapsed = false,
}: {
  gameId: string;
  game: GameView;
  isPlayer: boolean;
  hl: Highlighting;
  /** only the top of each card shows; a hovered card rises in full above the strip */
  collapsed?: boolean;
}) {
  const hands = useMemo(() => handsOf(game, isPlayer), [game, isPlayer]);
  const handKey = useTable((s) => s.handKey);
  const setHandKey = useTable((s) => s.setHandKey);
  useCatalogReady(hands.some((h) => h.cards.some((c) => c.kind === 'simple')));

  const hand = hands.find((h) => h.key === handKey) ?? hands[0];
  const handScroll = usePrefs((s) => s.handScroll);
  const container = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(900);
  const [availableHeight, setAvailableHeight] = useState(200);
  const [hovered, setHovered] = useState<string | null>(null);
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const measure = () => {
      setAvailable(el.clientWidth);
      setAvailableHeight(el.clientHeight);
    };
    measure();
    return observeSize(el, measure);
  }, []);

  const top = collapsed ? COLLAPSED_TOP : TOP_PAD;
  /* Folding or unfolding the hand moves the cards a long way at once (the hand area changes height): they slide
     there instead, the same both ways. FLIP: after the change, start the row where it was and spring it home. */
  const slide = useMotionValue(0);
  const cardsAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = container.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    // screen px → layout px (the table may be zoomed)
    const k = rect.height ? el.offsetHeight / rect.height : 1;
    // where the cards sit without the slide (it may still be running from the last fold)
    const now = rect.top * k - slide.get() + top;
    if (cardsAt.current != null && cardsAt.current !== now) {
      slide.jump(slide.get() + cardsAt.current - now);
      animate(slide, 0, { type: 'spring', stiffness: 420, damping: 40, mass: 0.8 });
    }
    cardsAt.current = now;
  }, [collapsed, top, slide]);

  if (!hand) return null;
  const cards = hand.cards.map((entry) => (entry.kind === 'full' ? entry.card : cardFromSimple(entry.card)));
  const n = cards.length;
  // cards are sized from the measured hand height so the whole card is always visible, at any window size
  const CARD_WIDTH = Math.max(
    MIN_CARD_WIDTH,
    Math.min(
      MAX_CARD_WIDTH,
      Math.floor(((collapsed ? openHandHeight() : availableHeight) - TOP_PAD - BOTTOM_ROOM) * CARD_ASPECT),
    ),
  );
  const cardHeight = heightOf(CARD_WIDTH);
  // collapsed, a hovered card rises until all of it (enlarged) clears the strip's bottom edge
  const lift = collapsed ? top + cardHeight - availableHeight + COLLAPSED_RAISE_GAP : LIFT;

  const gap = 8;
  // spread the cards over the whole row (less a margin), overlapping only as much as that requires
  const room = available - 48;
  const natural = n * CARD_WIDTH + (n - 1) * gap;
  const step = n > 1 && natural > room ? (room - CARD_WIDTH) / (n - 1) : CARD_WIDTH + gap;
  const hoveredIndex = cards.findIndex((c) => c.id === hovered);
  // the scrolling hand (a preference): a row too full to lay out side by side wraps into rows, one in view at a time
  const scrolling = handScroll && !collapsed && n > 1 && natural > room;
  /* While a card is hovered the row is laid out again. With room to spare the row just widens for the enlarged
     card. Otherwise the hovered card stays where it was (under the pointer, whichever end of the row it is at),
     the row keeps its ends, and the cards on each side share their side's room in equal visible strips: those on
     the left show their left edges, those on the right (each tucked under its left-hand neighbour while a card is
     raised) their right edges, so both ends of the row behave alike. The hovered card never covers a neighbour
     completely, nothing is pushed past the ends of the row, and each card keeps a strip the pointer can land on. */
  const centres = (() => {
    const base = cards.map((_, i) => (i - (n - 1) / 2) * step);
    if (hoveredIndex < 0 || n < 2) return base;
    const h = hoveredIndex;
    const raised = CARD_WIDTH * LIFT_SCALE;
    if (natural + raised - CARD_WIDTH <= room) {
      const shift = (raised - CARD_WIDTH) / 2;
      return base.map((c, i) => c + (i < h ? -shift : i > h ? shift : 0));
    }
    const MIN_STRIP = 4;
    const rowLeft = base[0]! - CARD_WIDTH / 2;
    const rowRight = base[n - 1]! + CARD_WIDTH / 2;
    const after = n - 1 - h;
    // where it was, moved only as far as its neighbours need to keep their strips
    const lowest = rowLeft + raised / 2 + h * MIN_STRIP;
    const highest = rowRight - raised / 2 - after * MIN_STRIP;
    const c = Math.min(Math.max(base[h]!, lowest), highest);
    const leftStrip = h > 0 ? (c - raised / 2 - rowLeft) / h : 0;
    const rightStrip = after > 0 ? (rowRight - (c + raised / 2)) / after : 0;
    return cards.map((_, i) =>
      i < h
        ? rowLeft + i * leftStrip + CARD_WIDTH / 2
        : i > h
          ? rowRight - (n - 1 - i) * rightStrip - CARD_WIDTH / 2
          : c,
    );
  })();
  // a card's left edge in the row, on a whole pixel (an image between pixels is redrawn blurred)
  const at = (centre: number) => Math.round(available / 2 + centre - CARD_WIDTH / 2);
  const halfWidth = (i: number) => ((i === hoveredIndex ? LIFT_SCALE : 1) * CARD_WIDTH) / 2;
  /* Each card's pointer zone is the part of the row it shows: from its own left edge to where the next card
     starts, or, right of a raised card (where each card lies under its left-hand neighbour), from where the card
     before it ends to its own right edge. The raised card owns all of itself. */
  const zones = cards.map((_, i) => {
    const left = centres[i]! - halfWidth(i);
    const right = centres[i]! + halfWidth(i);
    if (hoveredIndex >= 0 && i > hoveredIndex) {
      const from = Math.max(left, centres[i - 1]! + halfWidth(i - 1));
      return { left: from, width: Math.max(0, right - from) };
    }
    const to =
      i === n - 1 || i === hoveredIndex ? right : Math.min(right, centres[i + 1]! - halfWidth(i + 1));
    return { left, width: Math.max(0, to - left) };
  });

  return (
    // collapsed, the cards run on below the strip, and the table clips them at the window's bottom edge
    <div className="relative flex h-full flex-col">
      {hands.length > 1 ? (
        <div
          role="tablist"
          aria-label="Visible hands"
          // at the hand's right, clear of the prompt above it
          className="absolute top-3 right-4 z-10 flex flex-col gap-0.5 rounded-2xl bg-bg-1/90 p-0.5 shadow-pop ring-1 ring-line"
        >
          {hands.map((h) => (
            <button
              key={h.key}
              role="tab"
              aria-selected={h.key === hand.key}
              onClick={() => setHandKey(h.key)}
              className={clsx(
                'flex h-7 items-center justify-between gap-3 rounded-full px-3 text-xs font-medium transition-colors duration-150',
                h.key === hand.key ? 'bg-bg-3 text-fg' : 'text-fg-muted hover:text-fg',
              )}
            >
              {h.label} <span className="tabular text-fg-muted">{h.cards.length}</span>
            </button>
          ))}
        </div>
      ) : null}
      <motion.div
        ref={container}
        className="relative h-full"
        style={{ y: slide }}
        aria-label={hand.label}
        role="list"
      >
        {scrolling ? (
          <div
            className="absolute inset-0 snap-y snap-mandatory [scrollbar-gutter:stable_both-edges] overflow-y-auto"
            style={{ scrollPaddingTop: top }}
          >
            <div
              className="flex flex-wrap justify-center gap-2"
              style={{ paddingTop: top, paddingBottom: top }}
            >
              {cards.map((card) => (
                <div
                  role="listitem"
                  key={card.id}
                  className={clsx(
                    'snap-start transition-[filter,translate] duration-[var(--dur-base)]',
                    CARD_ROUNDED,
                    card.id === hovered && '-translate-y-0.5 brightness-110',
                  )}
                >
                  <HandCard
                    gameId={gameId}
                    card={card}
                    marks={hl.marks(card.id, 'HAND')}
                    width={CARD_WIDTH}
                    onHover={(on) =>
                      setHovered((current) => (on ? card.id : current === card.id ? null : current))
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            <AnimatePresence initial={false}>
              {cards.map((card, i) => {
                const offset = i - (n - 1) / 2;
                const isHovered = i === hoveredIndex;
                return (
                  <motion.div
                    role="listitem"
                    key={card.id}
                    className="pointer-events-none absolute left-0"
                    style={{
                      top,
                      // while a card is raised, those right of it stack the other way (see the layout above)
                      zIndex: isHovered ? n + 1 : hoveredIndex >= 0 && i > hoveredIndex ? n - i : i,
                      originX: 0.5,
                      originY: 1,
                    }}
                    initial={{ opacity: 0, y: 90, x: at(offset * step), scale: 0.96 }}
                    animate={{
                      opacity: 1,
                      x: at(centres[i]!),
                      y: isHovered ? -lift : 0,
                      scale: isHovered ? LIFT_SCALE : 1,
                    }}
                    exit={{
                      opacity: 0,
                      y: -50,
                      scale: 0.92,
                      transition: { duration: 0.2, ease: [0.3, 0, 0.8, 0.15] },
                    }}
                    transition={{ type: 'spring', stiffness: 480, damping: 36, mass: 0.7 }}
                  >
                    <HandCard
                      gameId={gameId}
                      card={card}
                      marks={hl.marks(card.id, 'HAND')}
                      width={CARD_WIDTH}
                      onHover={(on) =>
                        setHovered((current) => (on ? card.id : current === card.id ? null : current))
                      }
                    />
                  </motion.div>
                );
              })}
            </AnimatePresence>
            {/* hover and clicks use the zones above rather than the moving art; the cards stay keyboard buttons */}
            {cards.map((card, i) => (
              <HandHit
                key={card.id}
                gameId={gameId}
                card={card}
                left={zones[i]!.left}
                width={zones[i]!.width}
                cardWidth={CARD_WIDTH}
                cardHeight={cardHeight}
                top={top}
                lift={lift}
                centre={centres[i]!}
                hovered={i === hoveredIndex}
                onHover={(on) =>
                  setHovered((current) => (on ? card.id : current === card.id ? null : current))
                }
              />
            ))}
          </>
        )}
        {n === 0 ? (
          <p
            className={clsx(
              'absolute inset-x-0 text-center text-xs text-fg-muted',
              collapsed ? 'top-3' : 'top-16',
            )}
          >
            {hand.label} is empty
          </p>
        ) : null}
      </motion.div>
    </div>
  );
}

/**
 * One card's pointer target: its visible strip of the row. While the card is raised, a second zone covers the
 * raised art above the row so moving onto it keeps the card up; the card's preview stands over that zone.
 */
function HandHit({
  gameId,
  card,
  left,
  width,
  cardWidth,
  cardHeight,
  top,
  lift,
  centre,
  hovered,
  onHover,
}: {
  gameId: string;
  card: CardView;
  /** zone start, in px from the row's centre */
  left: number;
  width: number;
  /** the card's (slid) centre, in px from the row's centre */
  centre: number;
  cardWidth: number;
  cardHeight: number;
  /** where the cards start in the row, and how far a hovered one rises */
  top: number;
  lift: number;
  hovered: boolean;
  onHover: (on: boolean) => void;
}) {
  const raised = useRef<HTMLDivElement>(null);
  const inspect = useInspectHover(card, raised);
  const handlers = {
    onPointerEnter: () => {
      inspect.onPointerEnter();
      onHover(true);
    },
    onPointerLeave: () => {
      inspect.onPointerLeave();
      onHover(false);
    },
    onClick: clickHandler(gameId, card),
    onAuxClick: (e: React.MouseEvent) => pinHandler(card, raised)(e),
  };
  const raisedTop = top + cardHeight - lift - cardHeight * LIFT_SCALE;
  // one `display: contents` parent, so moving between the strip and the raised zone is not a leave + enter
  return (
    <div aria-hidden className="contents cursor-pointer" data-hand-hit={card.id} {...handlers}>
      <div
        className="absolute"
        style={{ left: `calc(50% + ${left}px)`, width, top, height: cardHeight, zIndex: 70 }}
      />
      {hovered ? (
        // the raised card's final place (the art springs there)
        <div
          ref={raised}
          className="absolute"
          style={{
            left: `calc(50% + ${centre - (cardWidth * LIFT_SCALE) / 2}px)`,
            width: cardWidth * LIFT_SCALE,
            top: raisedTop,
            height: top - raisedTop,
            zIndex: 70,
          }}
        />
      ) : null}
    </div>
  );
}
