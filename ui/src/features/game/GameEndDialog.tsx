/**
 * End-of-game summary (END_GAME_INFO, §2.13), the old GameEndDialog: the result, the server's game / match /
 * additional lines, the match score, each player's life, and how long the game and match took. It lives at app
 * level; closing it leaves the ended game's table (GameTable), in place of the prompt's Close. Nothing here is sent to the server. The game log
 * file is written on its own (state/gameLog.ts, when the preference is on); "Save log" downloads a plain-text copy.
 */
import clsx from 'clsx';
import { Download, Flag, Handshake, Trophy } from 'lucide-react';
import type { GameEndView, PlayerView } from '@/bridge/types';
import { downloadText } from '@/components/ui/download';
import { Button, Dialog } from '@/components/ui/primitives';
import { duration } from '@/lib/time';
import { useApp, type GameEnd } from '@/state/app';
import { toMillis } from '@/state/gameLog';
import { usePrefs } from '@/state/prefs';
import { usePlayerAvatar } from '@/components/mtg/useAvatar';
import { tintFor } from './PlayerPlate';

/** how long from start to end, at least a minute; nothing if either is missing */
function timeTaken(start: unknown, end: unknown): string | null {
  const a = toMillis(start);
  const b = toMillis(end);
  if (a == null || b == null || b < a) return null;
  return duration(Math.max(60000, b - a));
}

type Outcome = 'won' | 'lost' | 'draw';

function outcome(view: GameEndView): Outcome {
  if (view.won) return 'won';
  return view.gameInfo?.toLowerCase().includes('draw') ? 'draw' : 'lost';
}

const RESULT: Record<Outcome, { title: string; icon: typeof Trophy; tone: string; glow: string }> = {
  won: { title: 'Victory', icon: Trophy, tone: 'text-accent', glow: 'bg-accent/15 ring-accent/40' },
  lost: { title: 'Defeat', icon: Flag, tone: 'text-danger', glow: 'bg-danger/12 ring-danger/35' },
  draw: { title: 'Draw', icon: Handshake, tone: 'text-fg-2', glow: 'bg-white/8 ring-line-strong' },
};

/** the server's extra line (GameEndView): its "You run out of time." reads as past tense here */
function additionalInfo(text: string | null | undefined): string {
  return (text ?? '').replace(/\bYou run out of time\b/g, 'You ran out of time').trim();
}

/** the log as plain text, one line per entry: "T7 · Mizzix  casts Lightning Bolt" */
function saveLog(end: GameEnd) {
  const strip = (html: string) =>
    new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, ' '), 'text/html').body.textContent ?? '';
  const lines = end.log.map((entry) =>
    entry.type === 'GAME'
      ? `${[entry.turnInfo, entry.actor?.name].filter(Boolean).join(' · ')}  ${strip(entry.message)}`
      : `${entry.time ?? ''} ${entry.username ? `${entry.username}: ` : ''}${strip(entry.message)}`.trim(),
  );
  const header = [end.view.gameInfo, end.view.matchInfo, additionalInfo(end.view.additionalInfo)]
    .filter(Boolean)
    .join('\n');
  const stamp = new Date(toMillis(end.view.endTime) ?? Date.now())
    .toISOString()
    .replace(/[-:]/g, '')
    .replace('T', '_')
    .slice(0, 15);
  downloadText(`archmage_game_${stamp}.txt`, `${header}\n\n${lines.join('\n')}\n`);
}

export function GameEndDialog() {
  const end = useApp((s) => s.gameEnd);
  const close = useApp((s) => s.closeGameEnd);
  const me = useApp((s) => s.username);
  const mine = usePrefs((s) => s.myColor);
  if (!end) return null;
  const { view } = end;
  const result = RESULT[outcome(view)];
  const Icon = result.icon;
  const gameTime = timeTaken(view.startTime, view.endTime);
  const matchTime = timeTaken(view.matchView?.startTime, view.matchView?.endTime || view.endTime);
  const needed = Math.max(1, view.winsNeeded || 1);
  // the server leaves GameEndView.loses unset (always 0): the other side of the score is the best opponent's wins
  const theirs = Math.max(0, ...(view.players ?? []).filter((p) => p.name !== me).map((p) => p.wins ?? 0));
  const tintOf = (name: string) => (name === me ? mine : tintFor(name));

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : close())}
      width="sm"
      title={
        <span className="flex items-center gap-3">
          <span className={clsx('flex size-10 items-center justify-center rounded-full ring-1', result.glow)}>
            <Icon className={clsx('size-5', result.tone)} />
          </span>
          <span className="flex flex-col">
            <span className="font-display text-2xl leading-tight">{result.title}</span>
            <span className="text-sm font-normal text-fg-2">{view.gameInfo}</span>
          </span>
        </span>
      }
      footer={
        <>
          {end.log.length ? (
            <Button onClick={() => saveLog(end)}>
              <Download className="size-4" /> Save log
            </Button>
          ) : null}
          <Button variant="primary" onClick={close} autoFocus>
            Close
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {needed > 1 ? (
          <section className="rounded-lg bg-bg-1/60 px-4 py-3 ring-1 ring-line" aria-label="Match">
            <div className="flex items-center justify-between text-[10px] font-semibold tracking-[0.1em] text-fg-muted uppercase">
              <span>Match</span>
              <span>First to {needed} wins</span>
            </div>
            <div className="mt-1.5 flex items-center gap-3">
              <span className="tabular text-2xl font-semibold text-fg">
                {view.wins}
                <span className="mx-1.5 text-fg-muted">–</span>
                {theirs}
              </span>
              <span className="flex gap-1" aria-hidden>
                {Array.from({ length: needed }, (_, i) => (
                  <span
                    key={i}
                    className={clsx('size-2 rounded-full', i < view.wins ? 'bg-accent' : 'bg-white/12')}
                  />
                ))}
              </span>
            </div>
            <p className="mt-1 text-sm text-fg-2">{view.matchInfo}</p>
          </section>
        ) : (
          <p className="text-sm text-fg-2">{view.matchInfo}</p>
        )}

        <ul className="flex flex-col gap-1" aria-label="Players">
          {(view.players ?? []).map((p) => (
            <li key={p.playerId} className="flex items-center gap-3 rounded-md px-1 py-1">
              <EndAvatar player={p} isMe={p.name === me} tint={tintOf(p.name)} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-fg">{p.name}</span>
              {needed > 1 ? (
                <span className="tabular text-xs text-fg-muted">
                  {p.wins} {p.wins === 1 ? 'win' : 'wins'}
                </span>
              ) : null}
              <span className="tabular w-16 text-right text-sm text-fg-2">
                <span className="font-semibold text-fg">{p.life}</span> life
              </span>
            </li>
          ))}
        </ul>

        {additionalInfo(view.additionalInfo) ? (
          <p className="rounded-md bg-warning/10 px-3 py-2 text-sm text-warning">
            {additionalInfo(view.additionalInfo)}
          </p>
        ) : null}

        {gameTime || matchTime ? (
          <p className="text-xs text-fg-muted">
            {[gameTime && `Game ${gameTime}`, needed > 1 && matchTime && `Match ${matchTime}`]
              .filter(Boolean)
              .join(' · ')}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

/** a player's avatar (as on their plate), or their initial in their colour when they have none */
function EndAvatar({ player, isMe, tint }: { player: PlayerView; isMe: boolean; tint: string }) {
  const src = usePlayerAvatar(player, isMe);
  return (
    <span
      className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full font-display text-sm font-bold"
      style={{
        color: tint,
        background: `radial-gradient(120% 120% at 30% 20%, ${tint}55, ${tint}14 60%, transparent), var(--color-bg-3)`,
      }}
    >
      {src ? (
        <img src={src} alt="" className="size-full object-cover" draggable={false} />
      ) : (
        player.name.slice(0, 1).toUpperCase()
      )}
    </span>
  );
}
