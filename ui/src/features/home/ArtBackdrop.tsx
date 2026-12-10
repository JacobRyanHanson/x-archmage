/**
 * The home screen's backdrop: three slowly drifting reels of art crops, in full colour on the right and faded to
 * dark behind the form. The reels never loop: a card that drifts out is dropped and a new one, never shown lately,
 * joins at the other end, so the art keeps changing for as long as the screen is open.
 */
import { useReducedMotionConfig } from 'motion/react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cards } from '@/bridge/client';
import { imageUrl } from '@/components/mtg/imageUrl';
import { useApp } from '@/state/app';

interface ShowcaseCard {
  name: string;
  set: string;
  number: string;
}

/** each reel moves one card (plus the gap) on in this many seconds */
const SECONDS_PER_CARD = 15;
const GAP = 16;
/** names shown lately, which a new batch skips */
const RECENT = 60;

/** new art for the reels: random modern mythics from the bridge, a batch at a time, none shown lately */
function useArtSupply(): (() => ShowcaseCard | null) | null {
  const dbReady = useApp((s) => s.cardDatabaseReady);
  const pool = useRef<ShowcaseCard[]>([]);
  const recent = useRef<string[]>([]);
  const fetching = useRef(false);
  const [ready, setReady] = useState(false);
  // fetches a batch when the pool runs low: on start and whenever a card is taken (no timer)
  const refill = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!dbReady) return;
    // a batch that lands after a remount is kept all the same: the pool lives as long as the backdrop
    refill.current = () => {
      if (fetching.current || pool.current.length >= 16) return;
      fetching.current = true;
      cards<ShowcaseCard[]>('getShowcase', 32)
        .then((batch) => {
          const fresh = batch.filter(
            (c) => !recent.current.includes(c.name) && !pool.current.some((p) => p.name === c.name),
          );
          pool.current.push(...fresh);
          setReady(true);
        })
        .catch(() => undefined)
        .finally(() => (fetching.current = false));
    };
    refill.current();
  }, [dbReady]);

  // one function for the backdrop's life: the reels hold on to it
  const [take] = useState(() => () => {
    const card = pool.current.shift() ?? null;
    if (card) recent.current = [...recent.current.slice(-(RECENT - 1)), card.name];
    refill.current();
    return card;
  });
  return ready ? take : null;
}

export function ArtBackdrop() {
  const take = useArtSupply();
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden bg-bg-0">
      <div className="absolute inset-y-0 right-0 flex w-[62%] [transform-origin:center] rotate-[-8deg] gap-4 max-lg:w-full max-lg:opacity-25">
        {take ? [0, 1, 2].map((c) => <Reel key={c} take={take} up={c % 2 === 0} stagger={c / 3} />) : null}
      </div>
      {/* dark behind the form (it ends 480px in), clear soon after it, however wide the window */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,var(--color-bg-0)_500px,rgb(12_13_16/0.6)_560px,rgb(12_13_16/0)_660px)]" />
      <div className="absolute inset-0 bg-gradient-to-t from-bg-0/70 via-transparent via-25% to-bg-0/30 [mask-image:linear-gradient(to_right,black_500px,transparent_660px)]" />
    </div>
  );
}

let nextKey = 0;

/** a reel's card height plus the gap: how far it moves before its first card is wholly out */
function stepOf(track: HTMLElement | null): number {
  const first = track?.firstElementChild as HTMLElement | null;
  return first ? first.offsetHeight + GAP : 0;
}

/**
 * Whether the reel's first card is wholly out of the backdrop. The reels are turned, so a reel's own end is not the
 * screen's edge (the left one's top is well inside it): what counts is where the card is drawn.
 */
function firstGone(track: HTMLElement | null, frame: HTMLElement | null, up: boolean): boolean {
  const first = track?.firstElementChild;
  if (!first || !frame) return false;
  const card = first.getBoundingClientRect();
  const view = frame.getBoundingClientRect();
  return up ? card.bottom <= view.top : card.top >= view.bottom;
}

/** whether the reel's last card is drawn wholly past the backdrop's far edge, so a card joining after it is never seen */
function lastHidden(track: HTMLElement | null, frame: HTMLElement | null, up: boolean): boolean {
  const last = track?.lastElementChild;
  if (!last || !frame) return false;
  const card = last.getBoundingClientRect();
  const view = frame.getBoundingClientRect();
  return up ? card.top >= view.bottom : card.bottom <= view.top;
}

function place(track: HTMLElement | null, offset: number, up: boolean) {
  if (track) track.style.transform = `translateY(${up ? -offset : offset}px)`;
}

/**
 * One reel. Moving up, its cards stack from the top and the first one leaves over the top edge; moving down, they
 * stack from the bottom (column-reverse) and the first one leaves under the bottom edge. Either way the first card
 * is dropped once it is a whole card's step on and drawn wholly off the screen (firstGone), a new one joins at the
 * far end, and the offset steps back by that step in the same frame, so nothing jumps.
 */
function Reel({ take, up, stagger }: { take: () => ShowcaseCard | null; up: boolean; stagger: number }) {
  // reduced motion (the in-app preference or the OS setting, as App's MotionConfig folds them) holds the reels still
  const reduced = useReducedMotionConfig() ?? false;
  const box = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const offset = useRef(0);
  /** the first card was just dropped: the offset steps back by this much once that is drawn */
  const dropped = useRef(0);
  const [items, setItems] = useState<{ key: number; card: ShowcaseCard }[]>([]);

  /** a card was just added and isn't drawn yet */
  const adding = useRef(false);
  /** the first card has set the reel's starting point */
  const staggered = useRef(false);

  // after a card is dropped: step back by what it took, before the frame is drawn
  useLayoutEffect(() => {
    offset.current -= dropped.current;
    dropped.current = 0;
    adding.current = false;
    place(track.current, offset.current, up);
  });

  useEffect(() => {
    let frame = 0;
    let still = false;
    let last = performance.now();
    const tick = (now: number) => {
      const reel = track.current;
      const s = stepOf(reel);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (s && !staggered.current) {
        staggered.current = true;
        offset.current = stagger * s;
      }
      const busy = adding.current || dropped.current > 0;
      // the backdrop: the reels are turned, so a reel's own ends are not the screen's edges (each sits in or past them by
      // its place across the screen); whether a card is seen is where it is drawn in this
      const view = box.current?.parentElement?.parentElement ?? null;
      // until the reel reaches past both ends (a little more than its height), and while its last card is not yet out
      // of sight past the far edge, a card at a time: a card always joins unseen
      const short =
        !!reel &&
        !!box.current &&
        (reel.offsetHeight < box.current.clientHeight * 1.3 + 2 * s || !lastHidden(reel, view, up));
      // a card joining at the far end moves nothing already drawn, so the reel keeps moving while it does
      if (short && !busy) {
        const next = take();
        if (next) {
          adding.current = true;
          setItems((all) => [...all, { key: nextKey++, card: next }]);
        }
      }
      if (s && !reduced) {
        offset.current += (s / SECONDS_PER_CARD) * dt;
        // a card's step on, and out of sight: a card always leaves unseen
        if (offset.current >= s && !adding.current && dropped.current === 0 && firstGone(reel, view, up)) {
          const next = take();
          if (next) {
            dropped.current = s;
            setItems((all) => [...all.slice(1), { key: nextKey++, card: next }]);
          }
        }
      }
      place(reel, offset.current, up);
      // without motion, a full reel has nothing more to do until the window changes size
      still = reduced && !!s && !short && !busy;
      if (!still) frame = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (!still) return;
      still = false;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    window.addEventListener('resize', wake);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', wake);
    };
  }, [reduced, take, up, stagger]);

  return (
    <div ref={box} className="relative flex-1">
      <div
        ref={track}
        className={
          up
            ? 'absolute inset-x-0 top-0 flex flex-col gap-4 will-change-transform'
            : 'absolute inset-x-0 bottom-0 flex flex-col-reverse gap-4 will-change-transform'
        }
      >
        {items.map(({ key, card }) => (
          <img
            key={key}
            src={imageUrl({ ...card, imageNumber: 0 }, 'art_crop')}
            alt=""
            className="aspect-[4/3] w-full rounded-md object-cover opacity-0 shadow-card transition-opacity duration-1000"
            onLoad={(e) => (e.currentTarget.style.opacity = '1')}
          />
        ))}
      </div>
    </div>
  );
}
