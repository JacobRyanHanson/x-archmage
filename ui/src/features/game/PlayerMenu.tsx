/**
 * What right-clicking a player's banner offers: hiding kinds of permanent on their board (a view choice only; a "+N"
 * tile stands for what is hidden; Preferences hides kinds on every board), after any items of the caller's own.
 */
import { Coins, Eye, EyeOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { CARD_TYPE_ICONS } from '@/components/mtg/cardTypeIconPaths';
import { TypeIcon } from '@/components/mtg/TypeIcon';
import { ContextCheck, ContextItem, ContextSeparator, ContextSub } from '@/components/ui/menu';
import { usePrefs } from '@/state/prefs';
import { BOARD_KINDS, type BoardKind } from './model';
import { hiddenOn, useTable } from './table-store';

export function PlayerMenu({
  playerId,
  whose,
  children,
}: {
  playerId: string;
  /** whose board it is, as the rows say it: "your", "Lyra's" */
  whose: string;
  children?: ReactNode;
}) {
  const filters = useTable((s) => s.boardFilters);
  const setFilter = useTable((s) => s.setBoardFilter);
  const showAllOn = useTable((s) => s.showAllOn);
  const everywhere = usePrefs((s) => s.hiddenOnBoards);
  const here = hiddenOn(filters, playerId, everywhere);
  return (
    <>
      {children}
      {children ? <ContextSeparator /> : null}
      <ContextSub icon={<EyeOff />} label={`Hide on ${whose} board`}>
        {BOARD_KINDS.map(({ kind, label }) => (
          <ContextCheck
            key={kind}
            icon={<KindIcon kind={kind} />}
            checked={here.includes(kind)}
            onCheckedChange={(hide) => setFilter(playerId, kind, hide)}
          >
            {label}
          </ContextCheck>
        ))}
      </ContextSub>
      {/* always there (greyed out when nothing is hidden), so hiding a kind doesn't resize the menu under you */}
      <ContextItem
        icon={<Eye />}
        disabled={!here.length}
        reason={`Nothing is hidden on ${whose} board`}
        onSelect={() => showAllOn(playerId, here)}
      >
        Show every card on {whose} board
      </ContextItem>
    </>
  );
}

/** each kind's symbol, as the deck editor's type filters show it (tokens have none there) */
export function KindIcon({ kind }: { kind: BoardKind }) {
  if (kind === 'TOKEN') return <Coins />;
  return <TypeIcon paths={CARD_TYPE_ICONS[kind[0] + kind.slice(1).toLowerCase()]!} />;
}
