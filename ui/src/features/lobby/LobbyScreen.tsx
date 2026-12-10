/**
 * The server lobby (docs/spec/client-behavior.md §2): the tables to join or watch, the finished matches, who is
 * online and the lobby chat. Watched only while it is on screen (lobby-store.ts).
 */
import * as RadixPopover from '@radix-ui/react-popover';
import clsx from 'clsx';
import {
  ChevronDown,
  ChevronRight,
  Eye,
  FlaskConical,
  Layers,
  Lock,
  LogOut,
  Megaphone,
  Plus,
  SlidersHorizontal,
  Star,
  Swords,
  Trophy,
} from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { clockTime, duration } from '@/lib/time';
import { plural } from '@/lib/text';
import { useNow } from '@/lib/useNow';
import { session } from '@/bridge/client';
import type { MatchView, TableView } from '@/bridge/types';
import { DropdownItem, DropdownMenu } from '@/components/ui/menu';
import { cx, sectionLabel, tableClass } from '@/components/ui/classes';
import { Button, Dialog, SectionTitle, Th, Tooltip } from '@/components/ui/primitives';
import { HostingChip } from '@/features/host/HostPanel';
import { openPreferences } from '@/features/settings/preferences-store';
import { openFreeEditor } from '@/features/deckeditor/editor-store';
import { Wordmark } from '@/features/home/HomeScreen';
import { useApp } from '@/state/app';
import { useGames } from '@/state/games';
import { currentHost, usePrefs } from '@/state/prefs';
import { disconnect } from '@/state/session';
import {
  FILTER_GROUPS,
  filterTables,
  parseFilters,
  serializeFilters,
  SKILL_STARS,
  sortTables,
  type FilterKey,
} from './filters';
import { LobbyChat } from './LobbyChat';
import { isLimitedTournament, joinAs } from './join';
import { JoinTableDialog } from './JoinTableDialog';
import { NewTableDialog } from './NewTableDialog';
import { NewTournamentDialog } from './NewTournamentDialog';
import { createTestGame, TEST_GAMES } from './testGame';
import { WaitingTables } from './WaitingTables';
import { showFinishedMatches, showLobby, useLobby } from './lobby-store';
import { PlayersList } from './PlayersList';
import { useWaiting } from './waiting-store';

export function LobbyScreen({
  live = true,
  newTable = false,
  newTournament = false,
  joinTable,
}: {
  live?: boolean;
  /** previews: open with the New table / Join dialog showing */
  newTable?: boolean;
  newTournament?: boolean;
  joinTable?: TableView;
}) {
  const roomId = useApp((s) => s.mainRoomId);
  const filterString = usePrefs((s) => s.tableFilters);
  const selected = useMemo(() => parseFilters(filterString), [filterString]);
  const withFinished = selected.has('Finished');

  useEffect(() => {
    if (!live || !roomId) return;
    return showLobby(roomId, usePrefs.getState().tableFilters[2] !== '-');
  }, [live, roomId]);
  useEffect(() => {
    if (live) showFinishedMatches(withFinished);
  }, [live, withFinished]);

  return (
    <div className="flex h-full flex-col bg-bg-0">
      <LobbyTopBar />
      <ServerMessages />
      <div className="flex min-h-0 flex-1">
        <main className="relative flex min-w-0 flex-1 flex-col">
          <Tables
            selected={selected}
            newTable={newTable}
            newTournament={newTournament}
            joinTable={joinTable ?? null}
          />
          <WaitingTables />
        </main>
        <aside className="flex w-80 shrink-0 flex-col border-l border-line bg-bg-1">
          <PlayersList />
          <LobbyChat />
        </aside>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ top bar */

function LobbyTopBar() {
  const server = useApp((s) => s.serverLabel);
  const username = useApp((s) => s.username);
  const [confirm, setConfirm] = useState(false);
  // MageFrame.tryDisconnectOrExit counts the open tables: your games and the table you wait at
  const games = useGames((s) => Object.values(s.games).filter((g) => g.mode === 'play' && !g.over).length);
  const waiting = useWaiting((s) => s.tables.length);
  const active = games + waiting;
  const leave = (keep: boolean) => {
    setConfirm(false);
    void disconnect(keep);
  };
  return (
    <header className="flex h-12 shrink-0 items-center gap-4 border-b border-line bg-bg-1 px-4">
      <Wordmark size="sm" />
      <span aria-hidden className="h-4 w-px bg-line" />
      <span className="truncate text-sm text-fg-2">{server ?? 'Server'}</span>
      <HostingChip />
      <div className="ml-auto flex items-center gap-3">
        <span className="flex items-center gap-2 text-sm text-fg">
          <span className="size-2 rounded-full bg-success" aria-hidden />
          {username}
        </span>
        {/* the ghost buttons' own padding makes up the gap: 2px between them reads like the name's 12px */}
        <div className="flex items-center gap-0.5">
          <Button variant="ghost" size="sm" onClick={openFreeEditor}>
            <Layers className="size-3.5" /> Deck editor
          </Button>
          <Button variant="ghost" size="sm" onClick={openPreferences}>
            <SlidersHorizontal className="size-3.5" /> Preferences
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setConfirm(true)}>
            <LogOut className="size-3.5" /> Disconnect
          </Button>
        </div>
      </div>
      <Dialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Confirm disconnect"
        width="md"
        footer={
          <>
            <Button className="flex-1" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button className="flex-1" onClick={() => leave(true)}>
              Wait for me
            </Button>
            <Button variant="danger" className="flex-1" onClick={() => leave(false)}>
              Quit{active ? ` from ${plural(active, 'table')}` : ''}
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-fg-2">
          You are connected and have {plural(active, 'active table')}. You can quit from all your tables
          (concede) or ask the server to wait a few minutes for you to reconnect.
        </p>
      </Dialog>
    </header>
  );
}

/* ------------------------------------------------------------------ server messages */

/** one promotion message at a time; "next" cycles them. A URL in it makes the whole line a link (URLHandler). */
function ServerMessages() {
  const messages = useLobby((s) => s.serverMessages);
  const [index, setIndex] = useState(0);
  if (!messages.length) return null;
  const text = messages[index % messages.length] ?? '';
  const urls = text.split(/\s+/).filter((t) => /^(https?:\/\/|www\.)\S+/i.test(t));
  const href = urls.length ? (urls.at(-1)!.startsWith('www.') ? `http://${urls.at(-1)}` : urls.at(-1)) : null;
  const body = <span className="truncate">{text}</span>;
  return (
    <div className="flex h-9 shrink-0 items-center gap-2.5 border-b border-line bg-accent/[0.07] px-4 text-[13px] text-fg-2">
      <Megaphone className="size-3.5 shrink-0 text-accent" />
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="flex min-w-0 hover:text-fg hover:underline"
        >
          {body}
        </a>
      ) : (
        body
      )}
      {messages.length > 1 ? (
        <Tooltip content="Next message">
          <button
            type="button"
            aria-label="Next message"
            onClick={() => setIndex((i) => (i + 1) % messages.length)}
            className="ml-auto flex h-6 shrink-0 items-center gap-1 rounded-sm px-1.5 text-xs text-fg-muted hover:bg-white/6 hover:text-fg"
          >
            {(index % messages.length) + 1}/{messages.length}
            <ChevronRight className="size-3.5" />
          </button>
        </Tooltip>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ tables */

function Tables({
  selected,
  newTable,
  newTournament,
  joinTable,
}: {
  selected: Set<FilterKey>;
  newTable: boolean;
  newTournament: boolean;
  joinTable: TableView | null;
}) {
  const [creating, setCreating] = useState(newTable);
  const [tourney, setTourney] = useState(newTournament);
  const [joining, setJoining] = useState<TableView | null>(joinTable);
  const testMode = useLobby((s) => s.testMode);
  const roomId = useLobby((s) => s.roomId);
  const tables = useLobby((s) => s.tables);
  const finished = useLobby((s) => s.finished);
  const loaded = useLobby((s) => s.loaded);
  const username = useApp((s) => s.username);
  const ignoreList = usePrefs((s) => s.ignoreList);
  const host = usePrefs(currentHost);
  const shown = useMemo(
    () => sortTables(filterTables(tables, selected, ignoreList[host] ?? [])),
    [tables, selected, ignoreList, host],
  );
  // "Created … ago" keeps counting between table updates
  const now = useNow(30_000);
  const toggle = (key: FilterKey) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    usePrefs.getState().set('tableFilters', serializeFilters(next));
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-3 px-5 pt-4 pb-3">
        <h2 className="font-display text-lg font-semibold tracking-wide text-fg">Tables</h2>
        <span className="tabular text-sm text-fg-muted">
          {shown.length}
          {shown.length !== tables.length ? ` of ${tables.length}` : ''}
        </span>
        <div className="ml-2 flex items-center gap-1">
          {(['Waiting', 'Active', 'Finished'] as const).map((key) => (
            <Chip key={key} on={selected.has(key)} onClick={() => toggle(key)}>
              {key}
            </Chip>
          ))}
        </div>
        <FilterPopover selected={selected} toggle={toggle} />
        {/* the ways to start something, beside the filters rather than across the room */}
        <div className="ml-2 flex items-center gap-2">
          <Button size="sm" variant="primary" onClick={() => setCreating(true)}>
            <Plus className="size-3.5" /> New table
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setTourney(true)}>
            <Trophy className="size-3.5" /> New tournament
          </Button>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {testMode && roomId ? (
            // the server runs in test mode: one-click games against the AI
            <div className="flex items-center gap-1 rounded-md bg-warning/10 p-1 pl-2.5">
              <FlaskConical className="size-3.5 text-warning" aria-hidden />
              <span className={cx(sectionLabel, 'mr-1 text-warning')}>Test</span>
              {TEST_GAMES.map((game) => (
                <Button
                  key={game.name}
                  size="sm"
                  variant="ghost"
                  onClick={() => void createTestGame(roomId, game)}
                >
                  {game.label}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
        {creating ? <NewTableDialog onClose={() => setCreating(false)} /> : null}
        {tourney ? <NewTournamentDialog onClose={() => setTourney(false)} /> : null}
        {joining && roomId ? (
          <JoinTableDialog roomId={roomId} table={joining} onClose={() => setJoining(null)} />
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
        {/* fixed columns: the names and formats get the room, the short values keep a set width; each table a
            row of its own, rounded, with a little space between */}
        <table className={cx(tableClass, rowsClass)}>
          <colgroup>
            <col className="w-[24%]" />
            <col className="w-[18%]" />
            <col />
            <col className="w-[16%]" />
            {/* narrow windows fold the age into the status cell, so the players keep their room */}
            <col className="w-24 max-[1440px]:hidden" />
            <col className="w-[4.5rem]" />
            <col className="w-24" />
          </colgroup>
          <thead className="sticky top-0 z-10 bg-bg-0">
            <tr>
              <Th className="pl-3.5">Table</Th>
              <Th>Game</Th>
              <Th>Players</Th>
              <Th>Status</Th>
              <Th className="max-[1440px]:hidden">Created</Th>
              <Th>Skill</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {shown.map((table) => (
              <TableRow key={table.tableId} table={table} me={username} now={now} onJoin={setJoining} />
            ))}
          </tbody>
        </table>
        {!shown.length ? (
          <p className="py-16 text-center text-sm text-fg-muted">
            {!loaded
              ? 'Loading tables…'
              : tables.length
                ? 'No table matches the filters.'
                : 'No tables yet. Create one to start playing.'}
          </p>
        ) : null}
      </div>
      {selected.has('Finished') ? <Finished matches={finished} /> : null}
    </div>
  );
}

/** TablesTableModel's action: Join a waiting table (not your own), Watch a match, Show a tournament */
function actionOf(table: TableView, me: string | null): 'Join' | 'Watch' | 'Show' | null {
  const owner = table.controllerName === me || (me != null && table.controllerName.startsWith(`${me},`));
  if (table.tableState === 'WAITING') return owner ? null : 'Join';
  // constructing / drafting: Show for a tournament, else treated as dueling
  if (!['CONSTRUCTING', 'DRAFTING', 'DUELING'].includes(table.tableState)) return null;
  if (table.isTournament) return 'Show';
  return owner ? null : table.spectatorsAllowed ? 'Watch' : null;
}

/** one table; drawn again only when its table changed (the store keeps unchanged ones) or the clock ticked */
const TableRow = memo(function TableRow({
  table,
  me,
  now,
  onJoin,
}: {
  table: TableView;
  me: string | null;
  now: number;
  onJoin: (table: TableView) => void;
}) {
  // a game of this table you are playing, open in the app (left for the lobby, or brought back on reconnecting)
  const yours = useGames(
    (s) => Object.values(s.games).find((g) => g.mode === 'play' && g.tableId === table.tableId)?.gameId,
  );
  const action = yours ? 'Back to game' : actionOf(table, me);
  const [taken, total] = table.seatsInfo.split('/').map(Number);
  const open = (taken ?? 0) < (total ?? 0);
  const run = () => {
    if (yours) return useApp.getState().navigate({ screen: 'game', gameId: yours });
    const roomId = useLobby.getState().roomId;
    if (!roomId || !action) return;
    // Show / Watch: the server answers with SHOW_TOURNAMENT / WATCHGAME
    if (action !== 'Join') void session('watchTable', roomId, table.tableId).catch(() => undefined);
    // a limited tournament without a password is joined at once, with no deck (the pool comes later)
    else if (isLimitedTournament(table) && !table.passworded) void joinAs(roomId, table, null, '');
    else onJoin(table);
  };
  const players = table.controllerName ? table.controllerName.split(', ') : [];
  return (
    <tr onDoubleClick={run} className={rowClass}>
      <td className="max-w-0 py-2.5 pr-2.5 pl-3.5">
        <div className="flex items-center gap-2">
          <Tooltip content={table.isTournament ? 'Tournament' : 'Match'}>
            {table.isTournament ? (
              <Trophy className="size-3.5 shrink-0 text-accent" />
            ) : (
              <Swords className="size-3.5 shrink-0 text-fg-muted" />
            )}
          </Tooltip>
          <Tooltip whenTruncated content={table.tableName}>
            <span className="truncate font-medium text-fg">{table.tableName}</span>
          </Tooltip>
          {table.passworded ? (
            <Tooltip content="Password protected">
              <Lock className="size-3 shrink-0 text-fg-muted" />
            </Tooltip>
          ) : null}
          {table.rated ? <RatedMark /> : null}
        </div>
        <div className="truncate pl-5.5 text-xs text-fg-muted">{table.deckType}</div>
      </td>
      <td className="max-w-0 px-2.5 py-2.5">
        <Tooltip whenTruncated content={table.gameType}>
          <div className="truncate">{table.gameType}</div>
        </Tooltip>
        {table.additionalInfoShort ? (
          <Tooltip content={table.additionalInfoFull || table.additionalInfoShort}>
            <div className="truncate text-xs text-fg-muted">{table.additionalInfoShort}</div>
          </Tooltip>
        ) : null}
      </td>
      <td className="max-w-0 px-2.5 py-2.5">
        {/* the seats taken, then who sits there: the owner first; two lines before it cuts off */}
        <Tooltip whenTruncated content={table.controllerName}>
          <div className="flex max-h-[46px] flex-wrap items-center gap-1 overflow-hidden">
            <span
              className={clsx(
                'tabular rounded-full px-1.5 text-[11px] leading-5 font-semibold',
                open ? 'bg-success/15 text-success' : 'bg-white/6 text-fg-muted',
              )}
            >
              {table.seatsInfo}
            </span>
            {players.map((name, i) => (
              <span
                key={i}
                className={clsx(
                  'truncate rounded-full px-2 text-xs leading-5',
                  i === 0 ? 'bg-white/8 text-fg' : 'bg-white/[0.04] text-fg-2',
                )}
              >
                {name}
              </span>
            ))}
          </div>
        </Tooltip>
      </td>
      <td className="max-w-0 px-2.5 py-2.5">
        <div className="flex items-center gap-1.5">
          <span aria-hidden className={clsx('size-1.5 shrink-0 rounded-full', stateDot(table.tableState))} />
          <Tooltip whenTruncated content={table.tableStateText}>
            <span className="truncate">{table.tableStateText}</span>
          </Tooltip>
        </div>
        {/* who may join: the quit-ratio ceiling and the rating floor, when the table sets them */}
        {limits(table) ? (
          <Tooltip whenTruncated content={limits(table)}>
            <div className="truncate pl-3 text-xs text-fg-muted">{limits(table)}</div>
          </Tooltip>
        ) : null}
        <div className="pl-3 text-xs text-fg-muted min-[1440px]:hidden">{timeAgo(table.createTime, now)}</div>
      </td>
      <td className="truncate px-2.5 py-2.5 text-fg-muted max-[1440px]:hidden">
        <Tooltip content={new Date(table.createTime).toLocaleString()}>
          <span>{timeAgo(table.createTime, now)}</span>
        </Tooltip>
      </td>
      <td className="px-2.5 py-2.5">
        <Skill level={SKILL_STARS[table.skillLevel]?.length ?? 0} />
      </td>
      <td className="py-2.5 pr-3 pl-2.5 text-right">
        {action ? (
          <Button
            size="sm"
            variant={action === 'Join' || action === 'Back to game' ? 'primary' : 'secondary'}
            className="min-w-16"
            onClick={run}
          >
            {action === 'Join' ? null : action === 'Back to game' ? (
              <Swords className="size-3.5" />
            ) : (
              <Eye className="size-3.5" />
            )}
            {action}
          </Button>
        ) : null}
      </td>
    </tr>
  );
});

/** a table's state as a dot: waiting for players, being built or drafted, being played, over */
function stateDot(state: string): string {
  if (state === 'WAITING' || state === 'READY_TO_START' || state === 'STARTING') return 'bg-accent';
  if (state === 'DUELING' || state === 'SIDEBOARDING') return 'bg-success';
  if (state === 'CONSTRUCTING' || state === 'DRAFTING') return 'bg-info';
  return 'bg-fg-muted/50';
}

/** the lobby's tables: each row apart from the next, rounded, lighter on hover */
const rowsClass = '[border-spacing:0_4px] -mt-1';
const rowClass =
  'group text-fg-2 transition-colors [&>td]:bg-white/[0.025] hover:[&>td]:bg-white/[0.05] [&>td:first-child]:rounded-l-md [&>td:last-child]:rounded-r-md';

function limits(table: TableView): string {
  return [
    table.quitRatio && table.quitRatio !== '100' ? `Quit ≤ ${table.quitRatio}%` : null,
    table.minimumRating && table.minimumRating !== '0' ? `Rating ≥ ${table.minimumRating}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

function Skill({ level }: { level: number }) {
  const names = ['', 'Beginner', 'Casual', 'Serious'];
  return (
    <Tooltip content={names[level] || 'Any skill'}>
      <span className="flex gap-0.5" aria-label={names[level]}>
        {[1, 2, 3].map((i) => (
          <Star
            key={i}
            className={clsx('size-3', i <= level ? 'fill-accent text-accent' : 'text-white/15')}
          />
        ))}
      </span>
    </Tooltip>
  );
}

/**
 * the finished matches (MatchesTableModel), newest first, pinned under the tables with a scroll of their own;
 * tournaments Show, replays Replay
 */
function Finished({ matches }: { matches: MatchView[] }) {
  const sorted = useMemo(
    () => [...matches].sort((a, b) => new Date(b.endTime).getTime() - new Date(a.endTime).getTime()),
    [matches],
  );
  const show = (match: MatchView) => {
    const roomId = useLobby.getState().roomId;
    if (roomId) void session('watchTable', roomId, match.tableId).catch(() => undefined);
  };
  const replay = (gameId: string) => void session('replayGame', gameId).catch(() => undefined);
  return (
    <section className="flex max-h-[40%] min-h-0 shrink-0 flex-col border-t border-line px-5 pt-3">
      <SectionTitle className="mb-2 shrink-0">Finished matches · {matches.length}</SectionTitle>
      {sorted.length ? (
        <div className="min-h-0 overflow-y-auto pb-3">
          <table className={cx(tableClass, rowsClass)}>
            <colgroup>
              <col className="w-[34%]" />
              <col />
              <col className="w-28" />
              <col className="w-40" />
              <col className="w-28" />
            </colgroup>
            <tbody>
              {sorted.map((m) => (
                <tr key={m.matchId} className={rowClass}>
                  <td className="max-w-0 py-2 pr-2.5 pl-3.5">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-fg">{m.players}</span>
                      {m.rated ? <RatedMark /> : null}
                    </div>
                    <div className="truncate text-xs text-fg-muted">
                      {m.gameType} · {m.deckType}
                    </div>
                  </td>
                  <td className="max-w-0 px-2.5 py-2">
                    <Tooltip whenTruncated content={m.result}>
                      <div className="truncate">{m.result}</div>
                    </Tooltip>
                  </td>
                  <td className="px-2.5 py-2 whitespace-nowrap text-fg-muted">
                    {m.endTime ? matchLength(m.startTime, m.endTime) : ''}
                  </td>
                  {/* start – end, HH:mm:ss as the old list had them */}
                  <td className="tabular px-2.5 py-2 whitespace-nowrap text-fg-muted">
                    {clock(m.startTime)} – {clock(m.endTime)}
                  </td>
                  <td className="px-2.5 py-2 text-right">
                    {m.isTournament ? (
                      <Button size="sm" variant="secondary" className="min-w-16" onClick={() => show(m)}>
                        <Eye className="size-3.5" />
                        Show
                      </Button>
                    ) : m.replayAvailable && m.games.length > 1 ? (
                      // several games: choose which one to replay
                      <DropdownMenu
                        trigger={
                          <Button size="sm" variant="secondary" className="min-w-16">
                            Replay <ChevronDown className="size-3.5" />
                          </Button>
                        }
                      >
                        {m.games.map((gameId, i) => (
                          <DropdownItem key={gameId} onSelect={() => replay(gameId)}>
                            Game {i + 1}
                          </DropdownItem>
                        ))}
                      </DropdownMenu>
                    ) : m.replayAvailable && m.games[0] ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        className="min-w-16"
                        onClick={() => replay(m.games[0]!)}
                      >
                        Replay
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="pb-4 text-sm text-fg-muted">No finished matches yet.</p>
      )}
    </section>
  );
}

function RatedMark() {
  return <span className="shrink-0 rounded-sm bg-info/15 px-1 text-2xs font-semibold text-info">RATED</span>;
}

/* ------------------------------------------------------------------ filters */

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={clsx(
        'h-7 rounded-full px-3 text-xs font-medium transition-colors',
        on
          ? 'bg-bg-3 text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)]'
          : 'text-fg-muted shadow-[inset_0_0_0_1px_var(--color-line)] hover:text-fg-2',
      )}
    >
      {children}
    </button>
  );
}

/** every other filter group, in a popover; the button counts the toggles switched off */
function FilterPopover({ selected, toggle }: { selected: Set<FilterKey>; toggle: (key: FilterKey) => void }) {
  const groups = FILTER_GROUPS.filter((g) => g.label !== 'State');
  const off = groups.flatMap((g) => g.toggles).filter((t) => !selected.has(t.key)).length;
  return (
    <RadixPopover.Root>
      <RadixPopover.Trigger asChild>
        <button
          type="button"
          className={clsx(
            'flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium shadow-[inset_0_0_0_1px_var(--color-line)] transition-colors hover:text-fg',
            off ? 'text-accent' : 'text-fg-muted',
          )}
        >
          <SlidersHorizontal className="size-3.5" />
          Filters
          {off ? <span className="tabular">· {off} off</span> : null}
        </button>
      </RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          align="start"
          sideOffset={6}
          className="z-50 flex w-[26rem] animate-fade-in flex-col gap-4 rounded-lg bg-bg-2 p-4 shadow-modal"
        >
          {groups.map((group) => (
            <div key={group.label}>
              <SectionTitle as="div" className="mb-1.5">
                {group.label}
              </SectionTitle>
              <div className="flex flex-wrap gap-1">
                {group.toggles.map((t) => (
                  <Chip key={t.key} on={selected.has(t.key)} onClick={() => toggle(t.key)}>
                    {t.label}
                  </Chip>
                ))}
              </div>
            </div>
          ))}
          <p className="text-xs text-fg-muted">A group with nothing selected hides every table.</p>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

/* ------------------------------------------------------------------ time */

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' });

function timeAgo(time: string, now: number): string {
  const seconds = (new Date(time).getTime() - now) / 1000;
  if (Number.isNaN(seconds)) return '';
  const abs = Math.abs(seconds);
  if (abs < 60) return 'just now';
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), 'hour');
  return relative.format(Math.round(seconds / 86400), 'day');
}

/** a match's length; nothing when a time can't be read */
function matchLength(start: string, end: string): string {
  const ms = new Date(end).getTime() - new Date(start).getTime();
  return Number.isNaN(ms) ? '' : duration(ms);
}

/** HH:mm:ss; nothing (not the raw text, as clockTime gives) when the time can't be read */
function clock(time: string): string | null {
  return Number.isNaN(new Date(time).getTime()) ? '' : clockTime(time, true);
}
