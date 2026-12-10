/**
 * The home screen's backdrop: three slowly drifting reels of art crops, in full colour on the right and faded to
 * dark behind the form. The reels never loop: a card that drifts out is dropped and a new one, never shown lately,
 * joins at the other end, so the art keeps changing for as long as the screen is open.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cards } from '@/bridge/client';
import { imageUrl } from '@/components/mtg/CardImage';
import { useApp } from '@/state/app';
import { usePrefs } from '@/state/prefs';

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

function place(track: HTMLElement | null, offset: number, up: boolean) {
  if (track) track.style.transform = `translateY(${up ? -offset : offset}px)`;
}

/**
 * One reel. Moving up, its cards stack from the top and the first one leaves over the top edge; moving down, they
 * stack from the bottom (column-reverse) and the first one leaves under the bottom edge. Either way the first card
 * is dropped once it is a whole card's step out, a new one joins at the far end, and the offset steps back by the
 * same amount in the same frame, so nothing jumps.
 */
function Reel({ take, up, stagger }: { take: () => ShowcaseCard | null; up: boolean; stagger: number }) {
  // reduced motion (the in-app preference or the OS setting) holds the reels still
  const reduced =
    usePrefs((s) => s.reducedMotion) || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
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
      // until the reel reaches past both ends (it is turned, so a little more than its height), a card at a time
      const short = !!reel && !!box.current && reel.offsetHeight < box.current.clientHeight * 1.3 + 2 * s;
      if (short && !busy) {
        const next = take();
        if (next) {
          adding.current = true;
          setItems((all) => [...all, { key: nextKey++, card: next }]);
        }
      } else if (s && !reduced) {
        offset.current += (s / SECONDS_PER_CARD) * dt;
        if (offset.current >= s && !busy) {
          const next = take();
          if (next) {
            dropped.current = s;
            setItems((all) => [...all.slice(1), { key: nextKey++, card: next }]);
          }
        }
      }
      place(reel, offset.current, up);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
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
