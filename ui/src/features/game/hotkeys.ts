/**
 * The table's keys: XMage's default hotkeys (§4.2) so muscle memory carries over, Arena aliases (Space confirm, Enter
 * pass) and the table's own (enlarge, pin, flip, fold), all set in Preferences → Hotkeys. Ignored while typing or
 * while a modal choice is open, like isUserImputActive().
 */
import { useEffect, type RefObject } from 'react';
import type { PlayerView } from '@/bridge/types';
import { isTypingTarget } from '@/components/ui/dom';
import type { GameSession } from '@/state/games';
import { playerAction } from './actions';
import { escapeLayers, isModal } from './layers';
import { PASS_MODES } from './passModes';
import { promptControls } from './promptControls';
import { boundTo, matches, released } from '@/state/hotkeys';
import { canTurnOver } from '@/components/mtg/faces';
import { usePrefs } from '@/state/prefs';
import { useTable } from './table-store';

const PICKER_KEYS = /^(?:\d| |Enter|Backspace)$/;

export function useGameHotkeys(
  session: GameSession,
  me: PlayerView | null,
  chatInput: RefObject<HTMLInputElement | null>,
) {
  useEffect(() => {
    const isPlayer = session.mode === 'play';
    // isUserImputActive(): a modal game dialog, or any app modal (a request, message or confirm) over the table
    const modalOpen = () => isModal(session.dialog) || !!document.querySelector('[data-modal-dialog]');

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        // a button clicked before Esc would draw its keyboard focus ring now: Esc lets go of it (a box being typed
        // in keeps its focus)
        const focused = document.activeElement;
        if (focused instanceof HTMLElement && focused !== document.body && !isTypingTarget(focused))
          focused.blur();
        // Esc first goes to whatever lies over the prompt (a pinned preview, a menu, a dialog); see layers.ts
        if (escapeLayers(e)) return;
      }
      if (matches('switchChat', e)) {
        e.preventDefault();
        if (usePrefs.getState().sidePanelCollapsed) {
          // a minimised side panel opens first, then the chat box takes focus
          usePrefs.getState().set('sidePanelCollapsed', false);
          requestAnimationFrame(() => chatInput.current?.focus());
        } else if (document.activeElement === chatInput.current) chatInput.current?.blur();
        else chatInput.current?.focus();
        return;
      }
      if (isTypingTarget(e.target) || modalOpen()) return;
      // every key here is set in Preferences → Hotkeys; see state/hotkeys.ts
      const bound = boundTo(e);
      const table = useTable.getState();
      const prefs = usePrefs.getState();

      // for anyone at the table, watchers too
      if (bound === 'foldHand' || bound === 'foldBoard') {
        e.preventDefault();
        if (e.repeat) return;
        const pref = bound === 'foldHand' ? 'handCollapsed' : 'boardCollapsed';
        prefs.set(pref, !prefs[pref]);
        return;
      }
      if (bound === 'zoomPreview') {
        e.preventDefault();
        if (!e.repeat) table.setZoomed(true);
        return;
      }
      if (bound === 'pinPreview') {
        e.preventDefault();
        if (e.repeat) return;
        if (table.pinned) table.unpin();
        else if (table.inspected) table.pin(table.inspected.card, { anchor: table.inspected.anchor });
        return;
      }
      if (bound === 'flipPreview') {
        e.preventDefault();
        if (!e.repeat && table.inspected && canTurnOver(table.inspected.card)) table.turnOver();
        return;
      }
      if (!isPlayer) return;
      if (bound === 'firstManaAbility') {
        e.preventDefault();
        if (!e.repeat) playerAction(session.gameId, 'USE_FIRST_MANA_ABILITY_ON');
        return;
      }
      if (bound === 'holdPriority') {
        e.preventDefault();
        if (!table.holdingPriority) {
          table.setHolding(true);
          playerAction(session.gameId, 'HOLD_PRIORITY');
        }
        return;
      }
      // the picker owns digits, Space, Enter and Backspace; other set keys still act, as beside the old popup
      if (session.dialog?.kind === 'ability' && (!bound || PICKER_KEYS.test(e.key))) return;

      const mode = PASS_MODES.find((m) => m.hotkey === bound);
      if (mode && me) {
        e.preventDefault();
        table.setPendingSkip(mode.mode);
        playerAction(session.gameId, mode.action);
        return;
      }
      switch (bound) {
        case 'confirm':
          e.preventDefault();
          promptControls.confirm();
          return;
        case 'pass':
          e.preventDefault();
          promptControls.pass();
          return;
        case 'undo':
          e.preventDefault();
          promptControls.undo();
          return;
        case 'cancelSkip':
          e.preventDefault();
          table.setPendingSkip('cancel');
          playerAction(session.gameId, 'PASS_PRIORITY_CANCEL_ALL_ACTIONS');
          return;
        default:
      }
      // the prompt's own button letters, on keys no action has
      if (!bound && !e.altKey && !e.ctrlKey && !e.metaKey && !e.repeat && promptControls.key(e))
        e.preventDefault();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (released('zoomPreview', e)) useTable.getState().setZoomed(false);
      if (isPlayer && released('firstManaAbility', e))
        playerAction(session.gameId, 'USE_FIRST_MANA_ABILITY_OFF');
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [session, me, chatInput]);
}
