/**
 * Dragging cards between the deck and sideboard grids, and from the search results into either, with the pointer, not the browser's drag and drop: the
 * browser's drag image is a snapshot of the screen around the card, so in a stack the overlapping copies showed
 * in front of it. Here the card itself (or a small stack, for several) follows the pointer, the grid under it
 * lights up, and on release the cards fly from where they were to where they land.
 */
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import type { CardView } from '@/bridge/types';
import { cardHeight } from '@/components/mtg/cardGeometry';
import { CardImage } from '@/components/mtg/CardImage';
import type { Zone } from './editor-store';

interface Drag {
  /** the grid the cards come from, or the search results (new cards: the drop adds them) */
  from: Zone | 'search';
  ids: string[];
  /** the grabbed card, drawn on top of the stack */
  view: CardView;
  width: number;
  height: number;
  /** where in the card it was grabbed, so it stays under the pointer at the same spot */
  grabX: number;
  grabY: number;
  /** the grid under the pointer */
  over: Zone | null;
}

/** The drag as React needs it: what is dragged, from where, and the grid under it (not the pointer's every move). */
export const useDeckDrag = create<{ drag: Drag | null }>(() => ({ drag: null }));

/** the pointer during a drag, and the ghost that follows it: moved directly, once a frame, outside React */
const pointer = { x: 0, y: 0 };
let ghost: HTMLElement | null = null;
function placeGhost(drag: Drag): void {
  if (ghost)
    ghost.style.transform = `translate(${pointer.x - drag.grabX}px, ${pointer.y - drag.grabY}px) rotate(-2deg) scale(1.04)`;
}

/** each grid's move handler, so a drop can reach the grid under the pointer */
const targets = new Map<Zone, (ids: string[]) => void>();
export function registerDropTarget(zone: Zone, onMove: (ids: string[]) => void): () => void {
  targets.set(zone, onMove);
  return () => {
    if (targets.get(zone) === onMove) targets.delete(zone);
  };
}

const THRESHOLD = 5;
const zoneAt = (x: number, y: number): Zone | null =>
  (document
    .elementFromPoint(x, y)
    ?.closest('[data-deck-zone]')
    ?.getAttribute('data-deck-zone') as Zone | null) ?? null;

/**
 * Starts watching a press on a card: it becomes a drag once the pointer moves a few pixels, so clicks and
 * double-clicks still work. `ids` are read when the drag starts (the press may change the selection first).
 */
export function pressCard(
  e: React.PointerEvent<HTMLElement>,
  from: Zone | 'search',
  view: CardView,
  ids: () => string[],
  /** a search result's drop: add the card to that grid */
  add?: (to: Zone) => void,
): void {
  if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const el = e.currentTarget;
  const startX = e.clientX;
  const startY = e.clientY;
  let started = false;
  let frame = 0;

  /** once a frame: the ghost to the pointer, and the grid under it (React hears only when that changes) */
  const follow = () => {
    frame = 0;
    const drag = useDeckDrag.getState().drag;
    if (!drag) return;
    placeGhost(drag);
    const over = zoneAt(pointer.x, pointer.y);
    if (over !== drag.over) useDeckDrag.setState({ drag: { ...drag, over } });
  };
  const move = (ev: PointerEvent) => {
    pointer.x = ev.clientX;
    pointer.y = ev.clientY;
    if (!started) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < THRESHOLD) return;
      started = true;
      const r = el.getBoundingClientRect();
      // the ghost is a card, even when the press was on a list row
      const width = r.height > r.width ? r.width : 160;
      const height = cardHeight(width);
      useDeckDrag.setState({
        drag: {
          from,
          ids: ids(),
          view,
          width,
          height,
          grabX: r.height > r.width ? startX - r.left : width / 2,
          grabY: r.height > r.width ? startY - r.top : height * 0.12,
          over: zoneAt(ev.clientX, ev.clientY),
        },
      });
      document.documentElement.classList.add('deck-dragging');
      return;
    }
    if (!frame) frame = requestAnimationFrame(follow);
  };
  const end = (ev: PointerEvent) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    cancelAnimationFrame(frame);
    const drag = useDeckDrag.getState().drag;
    if (!started || !drag) return;
    document.documentElement.classList.remove('deck-dragging');
    // the click that follows the release is part of the drag, not a click on whatever is under it
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
    useDeckDrag.setState({ drag: null });
    const to = ev.type === 'pointerup' ? zoneAt(ev.clientX, ev.clientY) : null;
    if (drag.from === 'search') {
      if (to) add?.(to);
      return;
    }
    const onMove = to && to !== drag.from ? targets.get(to) : undefined;
    if (!onMove) return; // dropped where it came from, or outside: it flies back by itself (it never left)
    launch(drag.ids, (id) =>
      id === drag.ids[drag.ids.length - 1]
        ? new DOMRect(ev.clientX - drag.grabX, ev.clientY - drag.grabY, drag.width, drag.height)
        : undefined,
    );
    onMove(drag.ids);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

function swallow(e: MouseEvent) {
  e.stopPropagation();
  e.preventDefault();
}

/* ------------------------------------------------------------------ flights */

const pending = new Map<string, DOMRect>();

/** Remembers where these cards are now (or where `from` says), so they fly from there once they show elsewhere. */
export function launch(ids: string[], from?: (id: string) => DOMRect | undefined): void {
  for (const id of ids) {
    const rect =
      from?.(id) ?? document.querySelector(`[data-deck-card="${CSS.escape(id)}"]`)?.getBoundingClientRect();
    if (rect) pending.set(id, rect);
  }
  setTimeout(() => ids.forEach((id) => pending.delete(id)), 600);
}

/** A card element's ref: if it was just launched, it flies in from where it was. */
export function land(id: string, el: HTMLElement | null): void {
  if (!el) return;
  const from = pending.get(id);
  if (!from) return;
  pending.delete(id);
  const to = el.getBoundingClientRect();
  if (!to.width) return;
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  const s = from.width / to.width;
  if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
  el.animate(
    [
      { transform: `translate(${dx}px, ${dy}px) scale(${s})`, transformOrigin: 'top left', zIndex: 20 },
      { transform: 'none', transformOrigin: 'top left', zIndex: 20 },
    ],
    { duration: 320, easing: 'cubic-bezier(0.05, 0.7, 0.1, 1)' },
  );
}

/* ------------------------------------------------------------------ the ghost */

/** The dragged card under the pointer, with up to two more behind it for a several-card drag. */
export function DragGhost() {
  const drag = useDeckDrag((s) => s.drag);
  if (!drag) return null;
  const behind = Math.min(drag.ids.length - 1, 2);
  return createPortal(
    <div
      aria-hidden
      // its position is the pointer's, set outside React (placeGhost) so a move never re-renders it
      ref={(el) => {
        ghost = el;
        placeGhost(drag);
      }}
      className="pointer-events-none fixed top-0 left-0 z-[100]"
      style={{ width: drag.width, height: drag.height }}
    >
      {Array.from({ length: behind }, (_, i) => (
        <CardImage
          key={i}
          card={drag.view}
          displayWidth={drag.width}
          shaped
          className="absolute inset-0 size-full shadow-[0_0_0_1px_rgba(0,0,0,0.6)] brightness-75"
          style={{ transform: `translate(${(behind - i) * 6}px, ${(behind - i) * 6}px)` }}
        />
      ))}
      <CardImage
        card={drag.view}
        displayWidth={drag.width}
        shaped
        className="relative size-full shadow-[0_18px_40px_rgba(0,0,0,0.6),0_0_0_1px_rgba(0,0,0,0.5)]"
      />
    </div>,
    document.body,
  );
}
