/** How a game card answers the pointer: hover to inspect, a click sent to the server, a middle click to pin. */
import type { MouseEvent, RefObject } from 'react';
import type { CardView } from '@/bridge/types';
import { useDelayedHover } from '@/components/mtg/useDelayedHover';
import { clickIdOf, sendUUID } from './actions';
import { useTable } from './table-store';

/**
 * Hover-to-inspect with the user's delay (Arena/MTGO default 300 ms). `anchor` is the element the preview stands
 * over (a card raised from your hand); without one it goes beside the pointer.
 */
export function useInspectHover(card: CardView | null, anchor?: RefObject<Element | null>) {
  return useDelayedHover<CardView>(
    () => card,
    (shown) => useTable.getState().inspect(shown, { anchor: anchor?.current }),
    (shown) => useTable.getState().release(shown),
  );
}

/** A click sends the card to the server, exactly as it always did. */
export function clickHandler(gameId: string, card: CardView | null) {
  return (event: MouseEvent) => {
    if (!card || event.button !== 0) return;
    sendUUID(gameId, clickIdOf(card));
  };
}

/**
 * A middle click pins the card's preview open (where it stands, or above `anchor`), or unpins it when it is the one
 * pinned; the flip key turns it over. A left click is left to the game: it never pins, so no preview stands over the
 * next land or creature you are about to click; a right click to a card's own menu (trigger order).
 */
export function pinHandler(card: CardView | null, anchor?: RefObject<Element | null>) {
  return (event: MouseEvent) => {
    if (!card || event.button !== 1) return;
    event.preventDefault();
    useTable.getState().togglePin(card, { anchor: anchor?.current });
  };
}
