/**
 * "Waiting for players" (TableWaitingDialog, docs/spec/client-behavior.md §4), one panel per table you sit at,
 * docked over the lobby without blocking it: the seats, the table's chat, Start and the seat moves for the owner,
 * and Cancel, which leaves the table (the owner's leaving removes it).
 */
import clsx from 'clsx';
import { Bot, ChevronDown, ChevronUp, GripVertical, Users } from 'lucide-react';
import { useRef, useState, type CSSProperties, type HTMLAttributes } from 'react';
import type { SeatView, TableView } from '@/bridge/types';
import { PlayerAvatar } from '@/components/mtg/PlayerAvatar';
import { Button, Tooltip } from '@/components/ui/primitives';
import { useApp } from '@/state/app';
import { PLAYER_TYPE_NAMES } from './tableSettings';
import { flagEmoji } from './flags';
import { ChatPane } from './LobbyChat';
import { leaveWaiting, startWaiting, swapSeats, useWaiting, type WaitingTable } from './waiting-store';

export function WaitingTables() {
  const tables = useWaiting((s) => s.tables);
  if (!tables.length) return null;
  return (
    <div className="pointer-events-none absolute right-5 bottom-5 z-30 flex flex-row-reverse items-end gap-3">
      {tables.map((t) => (
        <WaitingPanel key={t.tableId} waiting={t} />
      ))}
    </div>
  );
}

function WaitingPanel({ waiting }: { waiting: WaitingTable }) {
  const { table, isOwner, tableId } = waiting;
  const [folded, setFolded] = useState(false);
  const [busy, setBusy] = useState<'start' | 'leave' | null>(null);
  const ready = table?.tableState === 'READY_TO_START';
  const seats = table?.seats ?? [];
  const taken = seats.filter((s) => s?.playerName).length;

  const run = async (kind: 'start' | 'leave') => {
    setBusy(kind);
    try {
      await (kind === 'start' ? startWaiting(tableId) : leaveWaiting(tableId));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section
      aria-label="Waiting for players"
      className="pointer-events-auto flex max-h-[min(640px,calc(100vh-10rem))] w-[440px] animate-rise-in flex-col overflow-hidden rounded-lg bg-bg-2 shadow-modal"
    >
      <header className="flex items-start gap-3 px-4 pt-3.5 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-fg">
            {table ? table.tableName : 'Waiting for players'}
          </h2>
          <Tooltip whenTruncated content={table ? `${table.deckType} · ${table.gameType}` : 'Joining…'}>
            <p className="truncate text-xs text-fg-muted">
              {table ? `${table.deckType} · ${table.gameType}` : 'Joining…'}
            </p>
          </Tooltip>
        </div>
        <StateChip ready={ready} open={seats.length - taken} known={Boolean(table)} />
        <Tooltip content={folded ? 'Show' : 'Fold'}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={folded ? 'Show the table' : 'Fold the table'}
            onClick={() => setFolded((v) => !v)}
          >
            {folded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </Button>
        </Tooltip>
      </header>

      {folded ? null : (
        <>
          <SeatList tableId={tableId} table={table} seats={seats} canMove={isOwner && ready} />
          <div className="flex h-44 min-h-0 flex-col bg-bg-1/60">
            <ChatPane chatId={waiting.chatId} label="Table chat" placeholder="Message the table" />
          </div>
        </>
      )}

      {/* like every dialog's footer: the buttons split its width */}
      <footer className="flex items-center gap-2 border-t border-line bg-bg-1/60 px-4 py-3 [&>button]:flex-1">
        <Button className="min-w-24" loading={busy === 'leave'} onClick={() => void run('leave')}>
          {isOwner ? 'Remove table' : 'Leave table'}
        </Button>
        {isOwner ? (
          <Button
            variant="primary"
            className="min-w-24"
            disabled={!ready}
            disabledReason={
              !table
                ? 'Waiting for the table from the server'
                : seats.length - taken > 0
                  ? `Waiting for ${seats.length - taken === 1 ? 'a player' : `${seats.length - taken} players`} to join`
                  : 'The table is not ready to start yet'
            }
            loading={busy === 'start'}
            onClick={() => void run('start')}
          >
            Start
          </Button>
        ) : null}
      </footer>
    </section>
  );
}

function StateChip({ ready, open, known }: { ready: boolean; open: number; known: boolean }) {
  if (!known) return null;
  return (
    <span
      className={clsx(
        'mt-0.5 inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full px-2.5 text-2xs font-semibold',
        ready ? 'bg-success/15 text-success' : 'bg-white/6 text-fg-2',
      )}
    >
      <span className={clsx('size-1.5 rounded-full', ready ? 'bg-success' : 'animate-pulse bg-fg-muted')} />
      {ready ? 'Ready to start' : `Waiting for ${open} more`}
    </span>
  );
}

/**
 * The seats. Once every seat is taken (READY_TO_START) the owner reorders them by dragging a row, or a row at a time
 * with Alt+↑/↓. The server only swaps two seats (swapSeats), so a move is the run of neighbour swaps the old client's
 * Move Up / Move Down made; the new order shows until the server's catches up.
 */
function SeatList({
  tableId,
  table,
  seats,
  canMove,
}: {
  tableId: string;
  table: TableView | null;
  seats: (SeatView | null)[];
  canMove: boolean;
}) {
  const [drag, setDrag] = useState<{
    from: number;
    to: number;
    dy: number;
    startY: number;
    step: number;
  } | null>(null);
  // the order we asked for, shown until the server's matches it (or someone leaves, or a swap is refused)
  const [pending, setPending] = useState<(SeatView | null)[] | null>(null);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const settled = pending !== null && (sameOrder(pending, seats) || !sameSeated(pending, seats));
  const shown = pending && !settled ? pending : seats;
  const can = canMove && Boolean(table);
  if (settled) setPending(null); // (React's adjust-state-while-rendering: no extra commit)

  // each move's swaps wait for the ones before it, as its seat numbers count from the order they leave
  const move = (from: number, to: number) => {
    if (to < 0 || to >= shown.length || to === from) return;
    const order = [...shown];
    order.splice(to, 0, ...order.splice(from, 1));
    setPending(order);
    const step = to > from ? 1 : -1;
    queue.current = queue.current
      .then(async () => {
        for (let k = from; k !== to; k += step) {
          if (!(await swapSeats(tableId, k, k + step))) throw new Error('seat swap refused');
        }
      })
      .catch(() => setPending(null));
  };

  // where row i sits while one is dragged: the dragged row under the pointer, the rows it passes one step aside
  // (and the seat number it would get there)
  const slot = (i: number) => {
    if (!drag) return i;
    const { from, to } = drag;
    if (i === from) return to;
    if (from < to && i > from && i <= to) return i - 1;
    if (to < from && i >= to && i < from) return i + 1;
    return i;
  };
  const offset = (i: number) => (drag ? (i === drag.from ? drag.dy : (slot(i) - i) * drag.step) : 0);

  return (
    <ol className="flex flex-col gap-px border-y border-line bg-line">
      {shown.map((seat, i) => (
        <SeatRow
          key={seat?.playerName || `open-${i}`}
          index={slot(i)}
          seat={seat}
          table={table!}
          movable={can}
          dragging={drag?.from === i}
          style={drag ? { transform: `translateY(${offset(i)}px)` } : undefined}
          rowProps={
            can
              ? {
                  tabIndex: 0,
                  'aria-keyshortcuts': 'Alt+ArrowUp Alt+ArrowDown',
                  onKeyDown: (e) => {
                    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
                    e.preventDefault();
                    move(i, e.key === 'ArrowUp' ? i - 1 : i + 1);
                  },
                  onPointerDown: (e) => {
                    if (e.button !== 0) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const step = e.currentTarget.getBoundingClientRect().height + 1;
                    setDrag({ from: i, to: i, dy: 0, startY: e.clientY, step });
                  },
                  onPointerMove: (e) => {
                    if (drag?.from !== i) return;
                    const dy = Math.max(
                      -i * drag.step,
                      Math.min((shown.length - 1 - i) * drag.step, e.clientY - drag.startY),
                    );
                    setDrag({ ...drag, dy, to: i + Math.round(dy / drag.step) });
                  },
                  onPointerUp: () => {
                    if (drag?.from === i && drag.to !== i) move(i, drag.to);
                    setDrag(null);
                  },
                  onPointerCancel: () => setDrag(null),
                }
              : undefined
          }
        />
      ))}
    </ol>
  );
}

const seatName = (s: SeatView | null) => s?.playerName ?? '';
const sameOrder = (a: (SeatView | null)[], b: (SeatView | null)[]) =>
  a.length === b.length && a.every((s, i) => seatName(s) === seatName(b[i] ?? null));
const sameSeated = (a: (SeatView | null)[], b: (SeatView | null)[]) =>
  a.length === b.length && a.map(seatName).sort().join('\n') === b.map(seatName).sort().join('\n');

function SeatRow({
  index,
  seat,
  table,
  movable,
  dragging,
  style,
  rowProps,
}: {
  index: number;
  seat: SeatView | null;
  table: TableView;
  movable: boolean;
  dragging: boolean;
  style?: CSSProperties;
  rowProps?: HTMLAttributes<HTMLLIElement>;
}) {
  const me = useApp((s) => s.username);
  const filled = Boolean(seat?.playerName);
  const ai = filled && seat!.playerType !== 'HUMAN';
  const rating = filled ? (table.limited ? seat!.limitedRating : seat!.constructedRating) : null;
  return (
    <li
      {...rowProps}
      style={style}
      className={clsx(
        'relative flex h-11 items-center gap-3 bg-bg-2 px-4 text-sm outline-none focus-visible:shadow-[inset_0_0_0_1px_var(--color-accent)]',
        movable && 'cursor-grab touch-none select-none',
        dragging && 'z-10 cursor-grabbing bg-bg-3 shadow-modal',
        // the rows the dragged one passes slide aside; none animates on the drop, where the new order takes their place
        style && !dragging && 'transition-transform duration-150 ease-[var(--ease-standard)]',
      )}
    >
      <span className="tabular w-4 shrink-0 text-right text-xs text-fg-muted">{index + 1}</span>
      {filled ? (
        <>
          <span className="flex w-6 shrink-0 justify-center" aria-hidden>
            {ai ? (
              <Bot className="size-4 text-fg-muted" />
            ) : (
              <PlayerAvatar
                name={seat!.playerName}
                isMe={seat!.playerName === me}
                fallback={flagEmoji(seat!.flagName)}
                className="size-6"
              />
            )}
          </span>
          <Tooltip
            title={seat!.playerName}
            content={
              seat!.history ? <HistoryList history={seat!.history} /> : PLAYER_TYPE_NAMES[seat!.playerType]
            }
          >
            <div className="min-w-0 flex-1">
              <div className="truncate text-fg">{seat!.playerName}</div>
              {seat!.history ? <div className="truncate text-2xs text-fg-muted">{seat!.history}</div> : null}
            </div>
          </Tooltip>
          <span className="shrink-0 text-xs text-fg-muted">
            {ai ? PLAYER_TYPE_NAMES[seat!.playerType] : rating ? `Rating ${rating}` : null}
          </span>
        </>
      ) : (
        <>
          <Users className="size-4 shrink-0 text-fg-muted/60" aria-hidden />
          <span className="flex-1 text-fg-muted italic">Open seat</span>
        </>
      )}
      {movable ? <GripVertical className="-mr-1.5 size-4 shrink-0 text-fg-muted/60" aria-hidden /> : null}
    </li>
  );
}

/** a seat's history (UserData.getHistory: "Matches: 3 (0%), Tourneys: …, Constructed Rating: 1500, …"), a line each */
function HistoryList({ history }: { history: string }) {
  const lines = history.split(/,\s*(?=[A-Z][\w ]*:)/).map((line) => {
    const at = line.indexOf(':');
    return at < 0 ? ['', line] : [line.slice(0, at), line.slice(at + 1).trim()];
  });
  return (
    <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5">
      {lines.map(([label, value], i) => (
        <div key={i} className="contents">
          <dt className="text-fg-muted">{label}</dt>
          <dd className="tabular text-fg">{value || '–'}</dd>
        </div>
      ))}
    </dl>
  );
}
