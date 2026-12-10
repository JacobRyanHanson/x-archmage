/**
 * A scrolling box that comes back where it was left: its place is kept under a key (for this browser tab, a reload
 * too), and set again when the box is shown. Content still arriving (a card list loading) doesn't undo it: the place
 * is set again as the content grows, until the reader scrolls themselves.
 */
import { useLayoutEffect, useRef, type RefObject, type UIEvent } from 'react';

const STORAGE_KEY = 'archmage.scroll';
const GIVE_UP_MS = 3000;

const kept: Map<string, number> = (() => {
  try {
    return new Map(Object.entries(JSON.parse(globalThis.sessionStorage?.getItem(STORAGE_KEY) ?? '{}')));
  } catch {
    return new Map();
  }
})();

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function keep(key: string, top: number): void {
  kept.set(key, top);
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      globalThis.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(kept)));
    } catch {
      // kept for this page only
    }
  }, 500);
}

/** `ref` (the box's own, when given) and `onScroll` for the scrolling box; a null key keeps nothing */
export function useKeptScroll<T extends HTMLElement>(key: string | null, own?: RefObject<T | null>) {
  const mine = useRef<T>(null);
  const ref = own ?? mine;
  useLayoutEffect(() => {
    const el = ref.current;
    const want = key ? (kept.get(key) ?? 0) : 0;
    if (!el || !want) return;
    el.scrollTop = want;
    const observer = new ResizeObserver(() => {
      if (el.scrollTop !== want) el.scrollTop = want;
    });
    for (const child of el.children) observer.observe(child);
    const stop = () => {
      observer.disconnect();
      clearTimeout(giveUp);
      for (const type of ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const)
        el.removeEventListener(type, stop);
      // what the restore itself scrolled to was kept meanwhile; the place stands until the reader moves it
      keep(key!, el.scrollTop || want);
    };
    const giveUp = setTimeout(stop, GIVE_UP_MS);
    for (const type of ['wheel', 'pointerdown', 'keydown', 'touchstart'] as const)
      el.addEventListener(type, stop);
    return stop;
  }, [key, ref]);
  const onScroll = (e: UIEvent<T>) => {
    if (key) keep(key, e.currentTarget.scrollTop);
  };
  return { ref, onScroll };
}
