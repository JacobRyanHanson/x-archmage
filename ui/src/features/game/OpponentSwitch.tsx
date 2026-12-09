/**
 * Multiplayer: a segmented switch in the top bar choosing whose board fills the opponents' area — everyone (the
 * grid) or one opponent at a time, who then gets the whole area and bigger cards. Purely a view: nothing is sent to
 * the game. Each opponent shows their life, with a dot for whose turn it is and who is being attacked.
 */
import clsx from 'clsx';
import { LayoutGrid } from 'lucide-react';
import type { ReactNode } from 'react';
import type { PlayerView } from '@/bridge/types';
import { Tooltip } from '@/components/ui/primitives';
import { tintFor } from './PlayerPlate';

export interface OpponentView {
  /** the opponent shown alone, or null for everyone */
  focus: string | null;
  attacked: Set<string>;
  onFocus: (playerId: string | null) => void;
}

export function OpponentSwitch({ others, view }: { others: PlayerView[]; view: OpponentView }) {
  const { focus, attacked, onFocus } = view;
  return (
    <nav
      aria-label="Whose board to show"
      className="flex min-w-0 items-center gap-0.5 rounded-lg bg-black/25 p-0.5 shadow-[inset_0_0_0_1px_var(--color-line)]"
    >
      <Segment label="Show every opponent" selected={focus === null} onSelect={() => onFocus(null)}>
        <LayoutGrid className="size-3.5 shrink-0" />
        All
      </Segment>
      {others.map((player) => {
        const underAttack = attacked.has(player.playerId);
        return (
          <Segment
            key={player.playerId}
            label={`Show only ${player.name} · ${player.life} life${player.isActive ? ' · their turn' : ''}${underAttack ? ' · being attacked' : ''}`}
            selected={focus === player.playerId}
            onSelect={() => onFocus(focus === player.playerId ? null : player.playerId)}
            dim={player.hasLeft}
          >
            <span className="min-w-0 truncate">{player.name}</span>
            <span className="tabular shrink-0 font-semibold" style={{ color: tintFor(player.name) }}>
              {player.life}
            </span>
            {underAttack || player.isActive ? (
              <span
                aria-hidden
                className={clsx('size-1.5 shrink-0 rounded-full', underAttack ? 'bg-danger' : 'bg-accent')}
              />
            ) : null}
          </Segment>
        );
      })}
    </nav>
  );
}

function Segment({
  label,
  selected,
  onSelect,
  dim,
  children,
}: {
  label: string;
  selected: boolean;
  onSelect: () => void;
  dim?: boolean;
  children: ReactNode;
}) {
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={selected}
        onClick={onSelect}
        className={clsx(
          'flex h-7 max-w-36 min-w-0 items-center gap-1.5 rounded-md px-2 text-xs font-medium whitespace-nowrap transition-colors',
          selected
            ? 'bg-bg-3 text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)]'
            : 'text-fg-muted hover:bg-white/5 hover:text-fg-2',
          dim && 'opacity-45 grayscale',
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}
