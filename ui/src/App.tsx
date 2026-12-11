/**
 * App shell: routes between screens. `#/preview/<screen>` renders screens from fixtures (no server needed) for
 * design review and design-doc screenshots.
 */
import { MotionConfig } from 'motion/react';
import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { loadSubTypeNames } from '@/components/mtg/typeLine';
import { TooltipProvider } from '@/components/ui/primitives';
import { GameEndDialog } from '@/features/game/GameEndDialog';
import { PreferencesDialog } from '@/features/settings/PreferencesDialog';
import { GameScreen } from '@/features/game/GameScreen';
import { HomeScreen } from '@/features/home/HomeScreen';
import { LobbyScreen } from '@/features/lobby/LobbyScreen';
import { DeckEditorScreen } from '@/features/deckeditor/DeckEditorScreen';
import { FREE_EDITOR } from '@/features/deckeditor/editor-store';
import { useDeckEditorKey } from '@/features/deckeditor/useDeckEditorKey';
import { DraftScreen } from '@/features/draft/DraftScreen';
import { PreviewScreen } from '@/features/preview/PreviewScreen';
import { tournamentOfTable } from '@/features/tournament/tournament-store';
import { TournamentScreen } from '@/features/tournament/TournamentScreen';
import { AppMessages } from '@/features/shell/AppMessages';
import { UpdateDialog } from '@/features/update/UpdateDialog';
import { ErrorBoundary } from '@/features/shell/ErrorBoundary';
import { useApp } from '@/state/app';
import { startEventRouting } from '@/state/events';
import { useGames } from '@/state/games';
import { applyVisualPrefs, usePrefs } from '@/state/prefs';

function useHash(): string {
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return hash;
}

/** a tournament's game closes back to that tournament's panel while it is open, any other to the lobby */
function closeGameScreen(gameId: string): void {
  const game = useGames.getState().games[gameId];
  const open = tournamentOfTable(game?.parentTableId) ?? tournamentOfTable(game?.tableId);
  useApp
    .getState()
    .navigate(
      open
        ? { screen: 'tournament', tournamentId: open.tournamentId, tableId: open.tableId }
        : { screen: 'lobby' },
    );
}

export function App() {
  const hash = useHash();
  const route = useApp((s) => s.route);
  const connection = useApp((s) => s.connection);
  const visual = usePrefs(useShallow((s) => ({ uiScale: s.uiScale, reducedMotion: s.reducedMotion })));
  useEffect(() => applyVisualPrefs(visual), [visual]);
  useEffect(() => startEventRouting(), []);
  useEffect(() => loadSubTypeNames(), []);
  useDeckEditorKey();

  const preview = /^#\/preview\/?(.*)$/.exec(hash);
  return (
    // one switch for every animation: the OS setting, or the in-app "reduce motion" preference
    <MotionConfig reducedMotion={visual.reducedMotion ? 'always' : 'user'}>
      <TooltipProvider delayDuration={400}>
        <div className="h-full">
          {/* a new screen starts without the last one's error */}
          <ErrorBoundary key={preview ? hash : JSON.stringify(route)}>
            {preview ? (
              <PreviewScreen screen={preview[1] || 'index'} />
            ) : route.screen === 'game' ? (
              <GameScreen gameId={route.gameId} onClose={() => closeGameScreen(route.gameId)} />
            ) : route.screen === 'construct' &&
              (connection === 'online' || route.editorId === FREE_EDITOR) ? (
              <DeckEditorScreen key={route.editorId} editorId={route.editorId} />
            ) : route.screen === 'draft' && connection === 'online' ? (
              <DraftScreen key={route.draftId} draftId={route.draftId} />
            ) : route.screen === 'tournament' && connection === 'online' ? (
              <TournamentScreen key={route.tournamentId} tournamentId={route.tournamentId} />
            ) : route.screen === 'lobby' && connection === 'online' ? (
              <LobbyScreen />
            ) : (
              <HomeScreen />
            )}
          </ErrorBoundary>
        </div>
        <ErrorBoundary>
          <GameEndDialog />
          <PreferencesDialog />
          <AppMessages />
          <UpdateDialog />
        </ErrorBoundary>
      </TooltipProvider>
    </MotionConfig>
  );
}
