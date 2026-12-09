/**
 * "Waiting for players" (TableWaitingDialog, docs/spec/client-behavior.md §4), one panel per table you sit at,
 * docked over the lobby without blocking it: the seats, the table's chat, Start and the seat moves for the owner,
 * and Cancel, which leaves the table (the owner's leaving removes it).
 */
import clsx from 'clsx';
import { ArrowDown, ArrowUp, Bot, ChevronDown, ChevronUp, Users } from 'lucide-react';
import { useState } from 'react';
import type { SeatView, TableView } from '@/bridge/types';
import { Button, Tooltip } from '@/components/ui/primitives';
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
          <Tooltip whenTruncated content={table ? `${table.deckType} / ${table.gameType}` : 'Joining…'}>
            <p className="truncate text-xs text-fg-muted">
              {table ? `${table.deckType} / ${table.gameType}` : 'Joining…'}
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
          <ol className="flex flex-col gap-px border-y border-line bg-line">
            {seats.map((seat, i) => (
              <SeatRow
                key={i}
                index={i}
                seat={seat}
                table={table!}
                movable={isOwner}
                ready={ready}
                onMove={(to) => void swapSeats(tableId, i, to)}
              />
            ))}
          </ol>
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

function SeatRow({
  index,
  seat,
  table,
  movable,
  ready,
  onMove,
}: {
  index: number;
  seat: SeatView | null;
  table: TableView;
  movable: boolean;
  ready: boolean;
  onMove: (to: number) => void;
}) {
  const filled = Boolean(seat?.playerName);
  const ai = filled && seat!.playerType !== 'HUMAN';
  const rating = filled ? (table.limited ? seat!.limitedRating : seat!.constructedRating) : null;
  return (
    <li className="flex h-11 items-center gap-3 bg-bg-2 px-4 text-sm">
      <span className="tabular w-4 shrink-0 text-right text-xs text-fg-muted">{index + 1}</span>
      {filled ? (
        <>
          <span className="w-5 shrink-0 text-center" aria-hidden>
            {ai ? <Bot className="mx-auto size-4 text-fg-muted" /> : flagEmoji(seat!.flagName)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-fg">{seat!.playerName}</div>
            {seat!.history ? <div className="truncate text-2xs text-fg-muted">{seat!.history}</div> : null}
          </div>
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
      {movable ? (
        // Move Up / Move Down, only once every seat is taken (READY_TO_START)
        <span className="-mr-1.5 flex shrink-0 gap-0.5 text-fg-muted">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Move seat ${index + 1} up`}
            disabled={!ready || index === 0}
            onClick={() => onMove(index - 1)}
          >
            <ArrowUp className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Move seat ${index + 1} down`}
            disabled={!ready || index === table.seats.length - 1}
            onClick={() => onMove(index + 1)}
          >
            <ArrowDown className="size-3.5" />
          </Button>
        </span>
      ) : null}
    </li>
  );
}
