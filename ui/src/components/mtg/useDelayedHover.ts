import { useCallback, useEffect, useRef } from 'react';
import { usePrefs } from '@/state/prefs';

/**
 * Shows something after the user's hover delay (Preferences, read when the hover starts) and hides it when the pointer
 * leaves or the element goes away. `find` may be async; nothing shows if the pointer left meanwhile. `hide` gets what
 * this hover showed, so it can leave alone whatever another hover has shown since.
 */
export function useDelayedHover<T>(
  find: () => T | null | undefined | Promise<T | null | undefined>,
  show: (value: T) => void,
  hide: (value: T) => void,
) {
  const latest = useRef({ find, show, hide });
  useEffect(() => {
    latest.current = { find, show, hide };
  });
  const hover = useRef<{ on: boolean; timer: number | null; shown: T | null }>({
    on: false,
    timer: null,
    shown: null,
  });
  const onPointerLeave = useCallback(() => {
    const h = hover.current;
    h.on = false;
    if (h.timer) window.clearTimeout(h.timer);
    h.timer = null;
    if (h.shown != null) latest.current.hide(h.shown);
    h.shown = null;
  }, []);
  const onPointerEnter = useCallback(() => {
    const h = hover.current;
    h.on = true;
    if (h.timer) window.clearTimeout(h.timer);
    h.timer = window.setTimeout(async () => {
      h.timer = null;
      const value = await latest.current.find();
      if (!h.on || value == null) return;
      h.shown = value;
      latest.current.show(value);
    }, usePrefs.getState().hoverDelayMs);
  }, []);
  // an element removed while hovered (a card cast from the hand, a closed dialog) gets no pointerleave
  useEffect(() => onPointerLeave, [onPointerLeave]);
  return { onPointerEnter, onPointerLeave };
}
