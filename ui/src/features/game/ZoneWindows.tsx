/**
 * Zones (§6.7), shown in the side panel's Zones tab: every player's graveyard, exile and command zone, your
 * sideboard, a visible top of library, named exile zones and companions, all read straight from the game; and
 * revealed or looked-at cards, which keep their last content after the game stops sending them for two full rounds
 * of turns.
 * Cards send their id on click like everywhere.
 */
import {
  BookOpen,
  ChevronDown,
  Crown,
  Eye,
  Hand,
  Layers,
  ScanEye,
  Skull,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { SearchHeaderRow } from '@/components/ui/SearchField';
import {
  countChip,
  DropdownItem,
  DropdownLabel,
  DropdownMenu,
  DropdownSeparator,
} from '@/components/ui/menu';
import type { CardsView, GameView, SimpleCardsView } from '@/bridge/types';
import { ZoneCard } from './cards';
import { cardSearchText, type Highlighting, type ZoneName } from './model';
import { useTable, type StaleWindow } from './table-store';
import { isEmpty, type ZoneKind, type ZoneOption } from './zoneOptions';

const ZONE_OF: Record<ZoneKind, ZoneName> = {
  graveyard: 'GRAVEYARD',
  exile: 'EXILED',
  'named-exile': 'EXILED',
  sideboard: 'OUTSIDE',
  library: 'LIBRARY',
  command: 'COMMAND',
  revealed: 'ALL',
  lookedAt: 'ALL',
  companion: 'ALL',
  hand: 'HAND',
};

const simple = (cards: SimpleCardsView) => cards as unknown as CardsView;
/** a window that was showing these very cards already */
const sameCards = (a: StaleWindow | undefined, b: StaleWindow) => {
  if (!a) return false;
  const ids = Object.keys(a.cards);
  return ids.length === Object.keys(b.cards).length && ids.every((id) => id in b.cards);
};

/** rounds of turns (every player's turn once) revealed cards stay after the game stops showing them */
const KEEP_ROUNDS = 2;

/**
 * Keeps revealed and looked-at cards after the game stops sending them, and brings forward whatever newly appears:
 * a visible top of library (GamePanel :1209-1213), a named exile zone, revealed or looked-at cards, a companion.
 */
export function ZoneWindows({ game, isPlayer }: { game: GameView | null; isPlayer: boolean }) {
  /** the zones that come forward by themselves, as the last game showed them */
  const shown = useRef(new Set<string>());
  useEffect(() => {
    if (!game) return;
    const table = useTable.getState();
    const before = table.windows;
    // what was revealed two rounds of turns ago is let go (what the game still sends is put back just below)
    const keepTurns = KEEP_ROUNDS * Math.max(1, game.players.filter((p) => !p.hasLeft).length);
    const next = before.filter((w) => game.turn - w.turn < keepTurns);
    const upsert = (window: StaleWindow) => {
      const at = next.findIndex((w) => w.id === window.id);
      if (at >= 0) next[at] = window;
      else next.push(window);
    };
    for (const r of game.revealed ?? [])
      upsert({ id: `revealed:${r.name}`, kind: 'revealed', source: r.name, cards: r.cards, turn: game.turn });
    for (const l of game.lookedAt ?? [])
      upsert({
        id: `lookedAt:${l.name}`,
        kind: 'lookedAt',
        source: l.name,
        cards: simple(l.cards),
        turn: game.turn,
      });
    table.syncWindows(() => next);

    // in the order they used to open, the last one shown
    const live = [
      ...game.players.filter((p) => p.topCard).map((p) => `library:${p.playerId}`),
      ...(game.exiles ?? []).filter((e) => e?.id && !isEmpty(e.cards)).map((e) => `named-exile:${e.id}`),
    ];
    const companions = (game.companion ?? []).map((c) => `companion:${c.name}`);
    // another player's hand you were let see comes forward as it appears
    if (isPlayer) for (const name of Object.keys(game.watchedHands ?? {})) companions.push(`hand:${name}`);
    const added = [
      ...live.filter((id) => !shown.current.has(id)),
      // new reveals, and the same source revealing other cards (a second Cultivate)
      ...next
        .filter(
          (w) =>
            !sameCards(
              before.find((b) => b.id === w.id),
              w,
            ),
        )
        .map((w) => w.id),
      ...companions.filter((id) => !shown.current.has(id)),
    ];
    shown.current = new Set([...live, ...companions]);
    const focus = added.at(-1);
    if (focus) table.showZone(focus);
  }, [game, isPlayer]);

  // the zones are listed in the side panel's Zones tab: nothing to draw here
  return null;
}

const ICONS: Record<ZoneKind, LucideIcon> = {
  graveyard: Skull,
  exile: Eye,
  'named-exile': Eye,
  sideboard: Layers,
  library: BookOpen,
  command: Crown,
  revealed: Sparkles,
  lookedAt: ScanEye,
  companion: Crown,
  hand: Hand,
};

/** The Zones tab: a dropdown naming the zone on show, a search box, then its cards as a grid. */
export function ZonesView({
  gameId,
  hl,
  options,
  selected,
  onSelect,
}: {
  gameId: string;
  hl: Highlighting;
  options: ZoneOption[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState('');
  const current = options.find((o) => o.id === selected) ?? options[0];
  if (!current) return <p className="px-1 py-6 text-center text-xs text-fg-muted">No zones to show.</p>;
  const all = Object.values(current.cards ?? {});
  const q = query.trim().toLowerCase();
  const cards = q ? all.filter((c) => cardSearchText(c).includes(q)) : all;
  const Icon = ICONS[current.kind];
  const owners = [...new Set(options.map((o) => o.owner))];

  return (
    <div className="flex flex-col gap-2">
      <SearchHeaderRow
        header={
          <DropdownMenu
            align="start"
            trigger={
              <button
                type="button"
                aria-label="Choose a zone to view"
                className="flex h-9 w-full items-center gap-2 overflow-hidden rounded-lg px-2.5 text-left text-[13px] font-medium text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)] transition-colors hover:bg-white/6"
              >
                <Icon className="size-4 shrink-0 text-fg-2" />
                <span className="min-w-0 flex-1 truncate">
                  {current.owner}
                  {current.zone ? <span className="text-fg-2"> · {current.zone}</span> : null}
                </span>
                <span className={countChip}>{all.length}</span>
                <ChevronDown className="size-3.5 shrink-0 text-fg-muted" />
              </button>
            }
          >
            {owners.map((owner, i) => (
              <Fragment key={owner}>
                {i > 0 ? <DropdownSeparator /> : null}
                <DropdownLabel>{owner}</DropdownLabel>
                {options
                  .filter((o) => o.owner === owner)
                  .map((o) => {
                    const ItemIcon = ICONS[o.kind];
                    return (
                      <DropdownItem
                        key={o.id}
                        icon={<ItemIcon />}
                        count={Object.keys(o.cards ?? {}).length}
                        onSelect={() => {
                          onSelect(o.id);
                          setQuery('');
                        }}
                      >
                        {o.zone || o.owner}
                      </DropdownItem>
                    );
                  })}
              </Fragment>
            ))}
          </DropdownMenu>
        }
        iconLabel={`${current.owner}${current.zone ? ` · ${current.zone}` : ''}`}
        query={query}
        onQuery={setQuery}
        label={`Search ${current.owner} ${current.zone}`}
      />
      {cards.length ? (
        <div className="grid grid-cols-3 gap-1.5">
          {cards.map((card) => (
            <ZoneCard
              key={card.id}
              gameId={gameId}
              card={card}
              marks={hl.marks(card.id, ZONE_OF[current.kind], current.kind === 'lookedAt')}
              width={84}
            />
          ))}
        </div>
      ) : (
        <p className="px-1 py-6 text-center text-xs text-fg-muted">{q ? 'No cards match.' : 'Empty.'}</p>
      )}
    </div>
  );
}
