/**
 * Away from a match you are playing (the deck editor): a strip like the lobby's server messages says when the game
 * wants you — a request to answer, a notification that came while you were away, your turn or a question waiting.
 * It slides down over the row it covers; × puts it away until the game wants you for something new (the editor's
 * Exit is the way back).
 */
import clsx from 'clsx';
import { Bell, Swords, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { plainText } from '@/components/mtg/markup';
import { Tooltip } from '@/components/ui/primitives';
import { requestText } from '@/features/shell/requests';
import { useApp } from '@/state/app';
import { useGames } from '@/state/games';
import { alertEntry, isAlert } from './alerts';
import { useTable } from './table-store';

export function GameCallStrip({ overlay }: { overlay?: boolean }) {
  const game = useGames(
    useShallow((s) => {
      const g = Object.values(s.games).find((x) => x.mode === 'play' && !x.over && x.game);
      if (!g?.game) return null;
      return {
        gameId: g.gameId,
        // as the game's own title reads it: you first
        title: [...g.game.players]
          .sort((a, b) => Number(b.playerId === g.playerId) - Number(a.playerId === g.playerId))
          .map((p) => p.name)
          .join(' vs '),
        turn: g.game.turn,
        yourTurn: g.game.activePlayerId === g.playerId,
        // the game asked you something you haven't answered (a prompt or a choice)
        waiting: !!g.dialog || (!!g.feedback && !g.feedback.answered && g.feedback.mode !== 'INFORM'),
        prompt: g.dialog?.messageId ?? g.feedback?.messageId ?? 0,
      };
    }),
  );
  const gameId = game?.gameId ?? '';
  // the game's requests and answers go to its notifications, as in the game (no box over the editor): the strip
  // tells of them, and they are answered back in the game
  useEffect(() => {
    if (!gameId) return;
    useApp.setState({ requestsInChat: gameId });
    return () => useApp.setState({ requestsInChat: null });
  }, [gameId]);
  const request = useApp((s) => s.userRequests.find((r) => r.gameId === gameId) ?? null);
  // the notifications that came since you got here (the ones before, you saw or left in the game)
  const [since] = useState(() =>
    Object.fromEntries(
      Object.entries(useGames.getState().logs).map(([id, log]) => [id, log.at(-1)?.id ?? -1]),
    ),
  );
  const note = useGames(
    (s) => (s.logs[gameId] ?? []).findLast((e) => isAlert(e) && e.id > (since[gameId] ?? -1)) ?? null,
  );
  // the call you put away (×): it stays away until there is a new one
  const [dismissed, setDismissed] = useState<string | null>(null);

  const call = !game
    ? null
    : request
      ? {
          key: `r:${request.relatedUserId}:${request.message}`,
          alert: true,
          text: requestText(request).title,
        }
      : note
        ? { key: `n:${note.id}`, alert: true, text: plainText(alertEntry(note).message) }
        : game.yourTurn
          ? { key: `t:${game.turn}`, alert: false, text: "It's your turn" }
          : game.waiting
            ? { key: `w:${game.prompt}`, alert: false, text: 'The game is waiting for you' }
            : null;
  const shown = call && call.key !== dismissed ? call : null;
  // a request or notification waits in the game's Notifications tab: it is the tab open when you go back
  const alertKey = shown?.alert ? shown.key : null;
  useEffect(() => {
    if (alertKey) useTable.getState().setSideTab('alerts');
  }, [alertKey]);

  const Icon = shown?.alert ? Bell : Swords;
  const strip = shown && game && (
    <motion.div
      key="call"
      role="status"
      // overlay: slides down over a row of the screen's own (covering it exactly), opaque; else it opens a row
      initial={overlay ? { y: '-100%' } : { height: 0 }}
      animate={overlay ? { y: 0 } : { height: 36 }}
      exit={overlay ? { y: '-100%' } : { height: 0 }}
      transition={{ duration: 0.22, ease: [0.2, 0, 0, 1] }}
      className={clsx(
        'pointer-events-auto flex shrink-0 items-center gap-2.5 overflow-hidden border-b border-line pr-2 pl-4',
        'text-[13px] text-fg-2',
        overlay && 'h-full',
      )}
      style={{
        background: 'linear-gradient(rgb(226 179 86 / 0.07), rgb(226 179 86 / 0.07)), var(--color-bg-0)',
      }}
    >
      <Icon className="size-3.5 shrink-0 text-accent" />
      <span className="truncate text-fg">{shown.text}</span>
      <span className="shrink-0 text-fg-muted">·</span>
      <span className="truncate text-fg-muted">{game.title}</span>
      <Tooltip content="Dismiss">
        <button
          type="button"
          aria-label="Dismiss"
          onClick={() => setDismissed(shown.key)}
          className="ml-auto flex size-6 shrink-0 items-center justify-center rounded-sm text-fg-muted transition-colors hover:bg-white/6 hover:text-fg"
        >
          <X className="size-3.5" />
        </button>
      </Tooltip>
    </motion.div>
  );
  return overlay ? (
    // clips the slide to the row it covers, and lets the row be used when there is no strip
    <div className="pointer-events-none absolute inset-x-0 top-0 -bottom-px z-10 overflow-hidden">
      <AnimatePresence>{strip}</AnimatePresence>
    </div>
  ) : (
    <AnimatePresence>{strip}</AnimatePresence>
  );
}
