/** The non-component half of the chat pieces (see Chat.tsx): a speaker's colour and the feed behind a log or chat. */
import { useEffect, useLayoutEffect, useRef, useState, type UIEvent } from 'react';

/** someone's colour in a chat or log: you in your own (Preferences), everyone else in a quiet slate */
export function actorColor(name: string, me: string | null, mine: string): string {
  return name === me ? mine : '#9EAAC0';
}

/** a feed's lines drawn at first, and how many more each time the reader nears the oldest drawn */
const FEED_PAGE = 100;

/** where the reader left a view of a feed: following the newest, or reading back from a line */
interface Place {
  stick: boolean;
  count: number;
  /** the line at the top of the box, and how far below the box's top its top was */
  anchor: { id: number; offset: number } | null;
}

/**
 * A feed (a log or chat, up to a thousand lines of different heights): it draws only its newest lines, and earlier
 * ones as the reader scrolls up to them (`earlier` marks the spot and goes first in the box). It follows its newest
 * line while the reader is at (or within a line of) the bottom; while they read back, what they are reading stays
 * where it is as lines come and go around it. `view` names what is shown (e.g. the tab): each view keeps its own
 * place, so a reader who goes to another view and comes back finds the feed as they left it (following, or at the
 * line they were reading, with the earlier lines they had drawn). `enabled` false: the box shows something else, and
 * keeps only where each such view was scrolled to.
 */
export function useFeed<T extends { id: number }>(lines: T[], view: string, enabled = true) {
  const ref = useRef<HTMLDivElement>(null);
  // each view's place, kept as the reader scrolls (one record for the feed's life)
  const [places] = useState(() => new Map<string, Place>());
  // and where each view that isn't the feed was scrolled to
  const [tops] = useState(() => new Map<string, number>());
  const stick = useRef(true);
  const anchor = useRef<Place['anchor']>(null);
  const [drawn, setDrawn] = useState({ view, count: FEED_PAGE });
  const count = drawn.view === view ? drawn.count : (places.get(view)?.count ?? FEED_PAGE);
  if (drawn.view !== view) setDrawn({ view, count });
  const shown = lines.length > count ? lines.slice(-count) : lines;
  const more = lines.length > shown.length;
  const newest = shown.at(-1)?.id;

  const followed = useRef(newest);
  const placed = useRef<string | null>(null);
  // the lines as drawn, for the effect below (which runs only as lines come, not on every redraw)
  const drawnLines = useRef(shown);
  useLayoutEffect(() => {
    drawnLines.current = shown;
  });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!enabled) {
      if (placed.current !== view) el.scrollTop = tops.get(view) ?? 0;
      placed.current = view;
      return;
    }
    // back on a view (or on the feed after another tab): its place as the reader left it
    if (placed.current !== view) {
      placed.current = view;
      const kept = places.get(view);
      stick.current = kept?.stick ?? true;
      anchor.current = kept?.anchor ?? null;
      followed.current = newest;
    }
    const arrived = newest !== followed.current;
    followed.current = newest;
    if (stick.current) {
      // a new line with the reader back at the newest: the earlier lines drawn for reading back can go
      if (arrived && count > FEED_PAGE) setDrawn({ view, count: FEED_PAGE });
      el.scrollTop = el.scrollHeight;
      return;
    }
    const kept = anchor.current;
    const at = kept ? drawnLines.current.findIndex((l) => l.id === kept.id) : -1;
    const line = at < 0 ? null : el.children[at + (more ? 1 : 0)];
    if (kept && line)
      el.scrollTop += line.getBoundingClientRect().top - el.getBoundingClientRect().top - kept.offset;
  }, [view, newest, count, enabled, more, places, tops]);

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    const target = sentinel.current;
    if (!root || !target || !enabled) return;
    // a new observer reports at once, so a sentinel still in reach after a page loads loads the next
    const observer = new IntersectionObserver(
      (seen) => {
        if (seen.some((e) => e.isIntersecting))
          setDrawn((d) => (d.view === view ? { view, count: d.count + FEED_PAGE } : d));
      },
      { root, rootMargin: '600px 0px 0px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [view, count, more, enabled]);

  const onScroll = (e: UIEvent<HTMLElement>) => {
    const el = e.currentTarget;
    if (placed.current !== view) return;
    if (!enabled) {
      tops.set(view, el.scrollTop);
      return;
    }
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    const top = stick.current ? null : topLine(el);
    const line = top ? shown[top.index - (more ? 1 : 0)] : undefined;
    anchor.current = line ? { id: line.id, offset: top!.offset } : null;
    places.set(view, { stick: stick.current, count, anchor: anchor.current });
  };
  const earlier = more ? <div ref={sentinel} aria-hidden className="h-px" /> : null;
  return { ref, onScroll, shown, earlier };
}

/** the first child of a scrolled box still showing at its top, and where it is (by halving: children are in order) */
function topLine(el: HTMLElement): { index: number; offset: number } | null {
  const children = el.children;
  const top = el.getBoundingClientRect().top;
  let lo = 0;
  let hi = children.length - 1;
  if (hi < 0) return null;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (children[mid]!.getBoundingClientRect().bottom > top) hi = mid;
    else lo = mid + 1;
  }
  return { index: lo, offset: children[lo]!.getBoundingClientRect().top - top };
}
