/**
 * XMage's default hotkeys (§4.2) so muscle memory carries over, plus Arena aliases (Space confirm, Enter pass).
 * Ignored while typing or while a modal choice is open, like isUserImputActive().
 */
import { useEffect, type RefObject } from 'react';
import type { PlayerView } from '@/bridge/types';
import { isTypingTarget } from '@/components/ui/dom';
import type { GameSession } from '@/state/games';
import { playerAction } from './actions';
import { escapeLayers, isModal } from './layers';
import { PASS_MODES } from './passModes';
import { promptControls } from './PromptBar';
import { boundTo, matches } from '@/state/hotkeys';
import { usePrefs } from '@/state/prefs';
import { useTable } from './table-store';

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
      // Esc first goes to whatever lies over the prompt (a pinned preview, a menu, a dialog); see layers.ts
      if (e.key === 'Escape' && escapeLayers(e)) return;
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
      // a configured key (Preferences → Hotkeys) wins over the built-in extras below
      const bound = boundTo(e);

      // H folds the hand to a strip of card tops, B your board to its top line (each again to open), for anyone
      if (!bound && !e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat) {
        const fold = { h: 'handCollapsed', b: 'boardCollapsed' } as const;
        const pref = fold[e.key.toLowerCase() as keyof typeof fold];
        if (pref) {
          e.preventDefault();
          usePrefs.getState().set(pref, !usePrefs.getState()[pref]);
          return;
        }
      }
      if (
        !bound &&
        (e.key === 'q' || e.key === 'Q' || (e.altKey && (e.key === 'e' || e.key === 's'))) &&
        !e.repeat
      ) {
        useTable.getState().setZoomed(true);
        return;
      }
      if (!isPlayer) return;
      if (e.altKey && e.key === '1') {
        if (!e.repeat) playerAction(session.gameId, 'USE_FIRST_MANA_ABILITY_ON');
        e.preventDefault();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key === 'Enter' || e.key === ' ')) {
        if (!useTable.getState().holdingPriority) {
          useTable.getState().setHolding(true);
          playerAction(session.gameId, 'HOLD_PRIORITY');
        }
      }
      // the picker owns digits/Space/Enter/Backspace; the configured keys still act, as beside the old popup
      if (session.dialog?.kind === 'ability' && !bound) return;

      if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z') && !e.shiftKey) {
        e.preventDefault();
        promptControls.undo();
        return;
      }

      const mode = PASS_MODES.find((m) => m.hotkey === bound);
      if (mode && me) {
        e.preventDefault();
        useTable.getState().setPendingSkip(mode.mode);
        playerAction(session.gameId, mode.action);
        return;
      }
      if (bound === 'confirm') {
        e.preventDefault();
        promptControls.confirm();
        return;
      }
      if (bound === 'cancelSkip') {
        e.preventDefault();
        useTable.getState().setPendingSkip('cancel');
        playerAction(session.gameId, 'PASS_PRIORITY_CANCEL_ALL_ACTIONS');
        return;
      }
      // per-button keys (Esc, letters)
      if (!bound && !e.altKey && !e.ctrlKey && !e.metaKey && !e.repeat && promptControls.key(e)) {
        e.preventDefault();
        return;
      }
      switch (e.key) {
        case ' ':
          if (e.ctrlKey || e.metaKey) return;
          e.preventDefault();
          promptControls.confirm();
          return;
        case 'Enter':
          if (e.ctrlKey || e.metaKey) return;
          e.preventDefault();
          promptControls.pass();
          return;
        default:
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'q' || e.key === 'Q' || e.key === 'Alt' || e.key === 'e' || e.key === 's')
        useTable.getState().setZoomed(false);
      if (isPlayer && e.key === '1' && e.altKey) playerAction(session.gameId, 'USE_FIRST_MANA_ABILITY_OFF');
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [session, me, chatInput]);
}
