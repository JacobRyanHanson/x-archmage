/**
 * A tournament's panel (TournamentPanel, docs/spec/client-behavior.md §7): its state and clock, the players with
 * their points and results, every round's games (Watch the running ones when watching is allowed), and the
 * tournament chat. Quit Tournament leaves it for good; Close only closes the panel.
 */
import clsx from 'clsx';
import { Eye, LogOut, Trophy, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { session } from '@/bridge/client';
import type { TournamentView } from '@/bridge/types';
import { tableClass } from '@/components/ui/classes';
import { Button, ConfirmDialog, SectionTitle, Th, Tooltip } from '@/components/ui/primitives';
import { dateTime } from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { ChatPane } from '@/features/lobby/LobbyChat';
import { flagEmoji } from '@/features/lobby/flags';
import { useApp } from '@/state/app';
import {
  canQuit,
  canWatch,
  closeTournament,
  quitTournament,
  runOnDuration,
  stateText,
  useTournaments,
  watchTournament,
} from './tournament-store';

const INTRO =
  'On this panel you can see the players, their state and the results of the games of the tournament. Also you can chat with the competitors of the tournament.';

export function TournamentScreen({ tournamentId, live = true }: { tournamentId: string; live?: boolean }) {
  const entry = useTournaments((s) => s.open[tournamentId]);
  const me = useApp((s) => s.username);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => (live ? watchTournament(tournamentId) : undefined), [live, tournamentId]);
  const view = entry?.view ?? null;

  return (
    <div className="flex h-full flex-col bg-bg-0">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-bg-1 px-4">
        <Trophy className="size-4 shrink-0 text-accent" aria-hidden />
        <h1 className="truncate font-display text-base font-semibold tracking-wide text-fg">
          {view?.tournamentName ?? 'Tournament'}
        </h1>
        {view ? <span className="truncate text-sm text-fg-muted">{view.tournamentType}</span> : null}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          {canQuit(view, me) ? (
            <Button variant="ghost" size="sm" onClick={() => setConfirm(true)}>
              <LogOut className="size-3.5" /> Quit tournament
            </Button>
          ) : null}
          <Tooltip content="Close the panel; you stay in the tournament">
            <Button variant="secondary" size="sm" onClick={() => closeTournament(tournamentId)}>
              <X className="size-3.5" /> Close
            </Button>
          </Tooltip>
        </div>
      </header>
      <div className="flex min-h-0 flex-1">
        <main className="min-w-0 flex-1 overflow-y-auto px-5 pt-4 pb-6">
          {view && entry ? (
            <>
              <Summary view={view} receivedAt={entry.receivedAt} />
              <Players view={view} me={me} />
              <Matches view={view} receivedAt={entry.receivedAt} />
            </>
          ) : (
            <p className="py-16 text-center text-sm text-fg-muted">Loading tournament…</p>
          )}
        </main>
        <aside className="flex w-80 shrink-0 flex-col border-l border-line bg-bg-1">
          <SectionTitle as="h2" className="px-3 pt-3 pb-1">
            Tournament chat
          </SectionTitle>
          <ChatPane
            chatId={entry?.chatId ?? null}
            label="Tournament chat"
            placeholder="Message the players"
            intro={INTRO}
          />
        </aside>
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Confirm quit tournament"
        body="Are you sure you want to quit the tournament?"
        cancel="No"
        action="Yes"
        onConfirm={() => void quitTournament(tournamentId).catch(() => undefined)}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ summary */

const TIMED = new Set(['Constructing', 'Drafting', 'Dueling']);

/** the state with its clock, run on between polls; when it started and ended */
function Summary({ view, receivedAt }: { view: TournamentView; receivedAt: number }) {
  const timed = TIMED.has(view.tournamentState) && Boolean(view.stepStartTime);
  // the clock's seconds turn over when the server's step time does (stateText counts from the step's start)
  const step = new Date(view.serverTime ?? '').getTime() - new Date(view.stepStartTime ?? '').getTime();
  const now = useNow(1000, timed, receivedAt - (Number.isFinite(step) ? step : 0));
  const since = receivedAt ? Math.max(0, now - receivedAt) : 0;
  return (
    <dl className="mb-6 grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)] gap-3">
      <Stat label="State" wide>
        <span className="tabular">{stateText(view, since)}</span>
      </Stat>
      <Stat label="Started">{dateTime(view.startTime)}</Stat>
      <Stat label="Finished">
        {view.endTime ? dateTime(view.endTime) : <span className="text-fg-muted">Running…</span>}
      </Stat>
    </dl>
  );
}

function Stat({ label, wide, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-md bg-bg-1 px-3.5 py-2.5 shadow-[inset_0_0_0_1px_var(--color-line)]">
      <SectionTitle as="dt">{label}</SectionTitle>
      <dd className={clsx('mt-0.5 truncate text-fg', wide ? 'text-[15px] font-semibold' : 'text-sm')}>
        {children}
      </dd>
    </div>
  );
}

/* ------------------------------------------------------------------ tables */

function Section({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  return (
    <section className="mb-7">
      <h3 className="mb-2 flex items-baseline gap-2">
        <span className="font-display text-base font-semibold tracking-wide text-fg">{title}</span>
        <span className="tabular text-sm text-fg-muted">{count}</span>
      </h3>
      {children}
    </section>
  );
}

/** TournamentPlayersTableModel: the server sorts them by points */
function Players({ view, me }: { view: TournamentView; me: string | null }) {
  return (
    <Section title="Players" count={view.players.length}>
      <table className={tableClass}>
        <colgroup>
          <col className="w-10" />
          <col className="w-[20%]" />
          <col className="w-[22%]" />
          <col className="w-16" />
          <col />
          <col className="w-[16%]" />
        </colgroup>
        <thead>
          <tr>
            <Th />
            <Th>Player</Th>
            <Th>State</Th>
            <Th className="text-right">Points</Th>
            <Th>Results</Th>
            <Th>History</Th>
          </tr>
        </thead>
        <tbody>
          {view.players.map((p) => (
            <tr
              key={p.name}
              className={clsx('[&>td]:border-b [&>td]:border-line/60', p.name === me && 'bg-accent/[0.06]')}
            >
              <td className="px-2.5 py-2 text-center text-base leading-none">
                <Tooltip content={p.flagName || 'world'}>
                  <span>{flagEmoji(p.flagName)}</span>
                </Tooltip>
              </td>
              <td className="max-w-0 px-2.5 py-2">
                <div className={clsx('truncate', p.name === me ? 'font-semibold text-accent' : 'text-fg')}>
                  {p.name}
                </div>
              </td>
              <td className="max-w-0 px-2.5 py-2">
                <Tooltip whenTruncated content={p.state}>
                  <div className={clsx('truncate', p.quit && 'text-fg-muted')}>{p.state}</div>
                </Tooltip>
              </td>
              <td className="tabular px-2.5 py-2 text-right font-semibold text-fg">{p.points}</td>
              <td className="px-2.5 py-2 break-words">{p.results}</td>
              <td className="max-w-0 px-2.5 py-2">
                <Tooltip whenTruncated content={p.history}>
                  <div className="truncate text-fg-muted">{p.history}</div>
                </Tooltip>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

/** TournamentMatchesTableModel: every game of every round, in order */
function Matches({ view, receivedAt }: { view: TournamentView; receivedAt: number }) {
  const games = view.rounds.flatMap((r) => r.games);
  // running games' durations tick on from when the data came
  const now = useNow(
    1000,
    games.some((g) => g.state.startsWith('Dueling')),
    receivedAt,
  );
  const since = receivedAt ? Math.max(0, now - receivedAt) : 0;
  return (
    <Section title="Matches" count={games.length}>
      {games.length ? (
        <table className={tableClass}>
          <colgroup>
            <col className="w-16" />
            <col className="w-[28%]" />
            <col className="w-[22%]" />
            <col />
            <col className="w-28" />
          </colgroup>
          <thead>
            <tr>
              <Th>Round</Th>
              <Th>Players</Th>
              <Th>State</Th>
              <Th>Result</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {games.map((g) => {
              const state = runOnDuration(g.state, since);
              return (
                <tr key={`${g.tableId};${g.gameId}`} className="[&>td]:border-b [&>td]:border-line/60">
                  <td className="tabular px-2.5 py-2 text-fg-muted">{g.roundNum}</td>
                  <td className="max-w-0 px-2.5 py-2">
                    <Tooltip whenTruncated content={g.players}>
                      <div className="truncate text-fg">{g.players}</div>
                    </Tooltip>
                  </td>
                  <td className="max-w-0 px-2.5 py-2">
                    <Tooltip whenTruncated content={state}>
                      <div
                        className={clsx('tabular truncate', g.state.startsWith('Dueling') && 'text-success')}
                      >
                        {state}
                      </div>
                    </Tooltip>
                  </td>
                  <td className="px-2.5 py-2 break-words">{g.result}</td>
                  <td className="px-2.5 py-2 text-right">
                    {canWatch(view, g.state) ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        className="min-w-16"
                        onClick={() => void session('watchTournamentTable', g.tableId).catch(() => undefined)}
                      >
                        <Eye className="size-3.5" />
                        Watch
                      </Button>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : (
        <p className="py-4 text-sm text-fg-muted">No games yet.</p>
      )}
    </Section>
  );
}
