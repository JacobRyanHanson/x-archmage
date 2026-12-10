/**
 * The game's title in the top bar: its players, "Archmage vs Mizzix vs Lyra", whoever's turn it is in gold (their
 * life and turn on hover). Only a title: showing one opponent alone is the right-click menu on their banner (Esc:
 * everyone again).
 */
import clsx from 'clsx';
import { Fragment } from 'react';
import type { PlayerView } from '@/bridge/types';
import { Tooltip } from '@/components/ui/primitives';

export function PlayersTitle({ players }: { players: PlayerView[] }) {
  return (
    <h1 className="min-w-0 truncate font-display text-sm font-semibold tracking-wide whitespace-nowrap text-fg">
      {players.map((player, i) => {
        const about = `${player.name} · ${player.life} life${player.isActive ? ' · their turn' : ''}${player.hasLeft ? ' · left the game' : ''}`;
        return (
          <Fragment key={player.playerId}>
            {i ? <span className="text-fg-muted"> vs </span> : null}
            <Tooltip content={about}>
              <span
                aria-label={about}
                className={clsx(
                  player.isActive && 'text-accent',
                  player.hasLeft && 'text-fg-muted line-through',
                )}
              >
                {player.name}
              </span>
            </Tooltip>
          </Fragment>
        );
      })}
    </h1>
  );
}
