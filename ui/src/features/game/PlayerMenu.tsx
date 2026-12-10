/**
 * What right-clicking a player's banner offers: hiding kinds of permanent on their board or on every board (a view
 * choice only; a "+N" tile stands for what is hidden), after any items of the caller's own (show them alone).
 */
import { Eye, EyeOff, Layers } from 'lucide-react';
import type { ReactNode } from 'react';
import { ContextCheck, ContextItem, ContextSeparator, ContextSub } from '@/components/ui/menu';
import { BOARD_KINDS } from './model';
import { hiddenOn, useTable } from './table-store';

export function PlayerMenu({
  playerId,
  whose,
  everyone,
  children,
}: {
  playerId: string;
  /** whose board it is, as the rows say it: "your", "Lyra's" */
  whose: string;
  /** every player at the table, by id */
  everyone: string[];
  children?: ReactNode;
}) {
  const filters = useTable((s) => s.boardFilters);
  const setFilter = useTable((s) => s.setBoardFilter);
  const clear = useTable((s) => s.clearBoardFilters);
  const others = everyone.filter((id) => id !== playerId);
  const here = hiddenOn(filters, playerId);
  const anywhere = filters.all.length > 0 || Object.values(filters.players).some((kinds) => kinds.length);
  return (
    <>
      {children}
      {children ? <ContextSeparator /> : null}
      <ContextSub icon={<EyeOff />} label={`Hide on ${whose} board`}>
        {BOARD_KINDS.map(({ kind, label }) => (
          <ContextCheck
            key={kind}
            checked={here.includes(kind)}
            onCheckedChange={(hide) => setFilter(playerId, kind, hide, others)}
          >
            {label}
          </ContextCheck>
        ))}
      </ContextSub>
      <ContextSub icon={<Layers />} label="Hide on every board">
        {BOARD_KINDS.map(({ kind, label }) => (
          <ContextCheck
            key={kind}
            checked={filters.all.includes(kind)}
            onCheckedChange={(hide) => setFilter(null, kind, hide, everyone)}
          >
            {label}
          </ContextCheck>
        ))}
        {anywhere ? (
          <>
            <ContextSeparator />
            <ContextItem icon={<Eye />} onSelect={() => clear(null, everyone)}>
              Show every card on every board
            </ContextItem>
          </>
        ) : null}
      </ContextSub>
      {here.length ? (
        <ContextItem icon={<Eye />} onSelect={() => clear(playerId, others)}>
          Show every card on {whose} board
        </ContextItem>
      ) : null}
    </>
  );
}
