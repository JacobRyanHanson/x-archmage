/**
 * The deck editor key (Ctrl+D by default, Preferences → Hotkeys), anywhere in the app: opens the free deck editor as
 * it was left, and in it goes back to where it was opened from (as Exit does).
 */
import { useEffect } from 'react';
import { isTypingTarget } from '@/components/ui/dom';
import { useApp } from '@/state/app';
import { matches } from '@/state/hotkeys';
import { closeEditor, FREE_EDITOR, openFreeEditor } from './editor-store';

export function useDeckEditorKey(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || !matches('deckEditor', e) || isTypingTarget(e.target)) return;
      // a dialog keeps its keys (and a card database still loading has no editor yet)
      if (document.querySelector('[data-modal-dialog]')) return;
      const app = useApp.getState();
      if (!app.cardDatabaseReady) return;
      e.preventDefault();
      if (app.route.screen === 'construct' && app.route.editorId === FREE_EDITOR) closeEditor(FREE_EDITOR);
      else openFreeEditor();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
