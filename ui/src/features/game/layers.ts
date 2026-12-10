/**
 * What lies over the table, and where Esc goes. Esc closes or answers one layer only, the topmost that is open:
 * a menu, then a pinned card preview, then a game dialog, then one opponent shown alone (back to everyone), then the
 * prompt's No/Cancel. Menus, tooltips and app
 * dialogs (Radix layers) close themselves on Esc before it reaches the table and mark it handled, which is how a menu
 * keeps the dialog and the prompt below it from seeing the same key.
 */
import { useEffect } from 'react';
import type { GameDialog } from '@/state/games';
import { useTable } from './table-store';

/**
 * Whether a game dialog holds the table (isUserImputActive): the ability picker and an optional target-cards choice
 * (asked in the prompt banner, its cards in the side panel's Choose tab) leave the table usable.
 */
export function isModal(dialog: GameDialog | null): boolean {
  if (!dialog) return false;
  if (dialog.kind === 'targetCards') return dialog.required;
  return dialog.kind !== 'ability';
}

/** the open game dialog's own Esc (a choice that may be cancelled), if it has one */
let dialogEscape: (() => void) | null = null;

/** While mounted, Esc reaching the dialog layer calls `onEscape`. */
export function useDialogEscape(onEscape: () => void) {
  useEffect(() => {
    dialogEscape = onEscape;
    return () => {
      if (dialogEscape === onEscape) dialogEscape = null;
    };
  });
}

/**
 * Esc for the layers above the prompt: whether one of them took it. The prompt's own answer to Esc comes after, from
 * the table's hotkeys, only when this returns false.
 */
export function escapeLayers(e: KeyboardEvent): boolean {
  // a menu (a tooltip, an app dialog) has already closed itself
  // on this key: the next Esc goes on down
  if (e.defaultPrevented) return true;
  const table = useTable.getState();
  if (table.pinned) {
    e.preventDefault();
    table.unpin();
    return true;
  }
  if (dialogEscape) {
    dialogEscape();
    return true;
  }
  // Archmage: one opponent shown alone goes back to the whole table
  if (table.opponentFocus) {
    e.preventDefault();
    table.setOpponentFocus(null);
    return true;
  }
  return false;
}
