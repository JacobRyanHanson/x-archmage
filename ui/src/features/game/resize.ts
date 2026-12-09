/**
 * One ResizeObserver for the whole table. When the table changes size (window, side panel, folds), every board,
 * plate and the hand re-measure in the same callback and React lays them all out in a single synchronous render
 * before the frame is painted: no frames of half-updated layout, and no render per element.
 */
import { flushSync } from 'react-dom';

const callbacks = new Map<Element, () => void>();
let observer: ResizeObserver | undefined;

/** Calls `onResize` whenever `el` changes size (and once when observing starts); returns the unobserve function. */
export function observeSize(el: Element, onResize: () => void): () => void {
  observer ??= new ResizeObserver((entries) =>
    flushSync(() => {
      for (const entry of entries) callbacks.get(entry.target)?.();
    }),
  );
  callbacks.set(el, onResize);
  observer.observe(el);
  return () => {
    callbacks.delete(el);
    observer?.unobserve(el);
  };
}
