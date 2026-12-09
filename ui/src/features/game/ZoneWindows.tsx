/**
 * Zones (§6.7), shown in the side panel's Zones tab: every player's graveyard, exile and command zone, your
 * sideboard, a visible top of library, named exile zones and companions, all read straight from the game; and
 * revealed or looked-at cards, which keep their last content after the game stops sending them until closed here.
 * Cards send their id on click like everywhere.
 */
import {
  BookOpen,
  ChevronDown,
  Crown,
  Eye,
  Layers,
  ScanEye,
  Skull,
  Sparkles,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Fragment, useEffect, useRef, useState } from 'react';
import { Tooltip } from '@/components/ui/primitives';
import { SearchField } from '@/components/ui/SearchField';
import { DropdownItem, DropdownLabel, DropdownMenu, DropdownSeparator } from '@/components/ui/menu';
import type { CardsView, GameView, SimpleCardsView } from '@/bridge/types';
import { ZoneCard } from './cards';
import type { Highlighting, ZoneName } from './model';
import { useTable, type StaleWindow } from './table-store';

export type ZoneKind =
  | 'graveyard'
  | 'exile'
  | 'sideboard'
  | 'library'
  | 'command'
  | 'named-exile'
  | 'revealed'
  | 'lookedAt'
  | 'companion';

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
};

const simple = (cards: SimpleCardsView) => cards as unknown as CardsView;
const isEmpty = (cards: CardsView | null | undefined) => !Object.keys(cards ?? {}).length;

/**
 * Keeps revealed and looked-at cards after the game stops sending them, and brings forward whatever newly appears:
 * a visible top of library (GamePanel :1209-1213), a named exile zone, revealed or looked-at cards, a companion.
 */
export function ZoneWindows({ game }: { game: GameView | null }) {
  /** the zones that come forward by themselves, as the last game showed them */
  const shown = useRef(new Set<string>());
  useEffect(() => {
    if (!game) return;
    const table = useTable.getState();
    const before = table.windows;
    const next = [...before];
    const upsert = (window: StaleWindow) => {
      const at = next.findIndex((w) => w.id === window.id);
      if (at >= 0) next[at] = window;
      else next.push(window);
    };
    for (const r of game.revealed ?? [])
      upsert({ id: `revealed:${r.name}`, kind: 'revealed', source: r.name, cards: r.cards });
    for (const l of game.lookedAt ?? [])
      upsert({ id: `lookedAt:${l.name}`, kind: 'lookedAt', source: l.name, cards: simple(l.cards) });
    table.syncWindows(() => next);

    // in the order they used to open, the last one shown
    const live = [
      ...game.players.filter((p) => p.topCard).map((p) => `library:${p.playerId}`),
      ...(game.exiles ?? []).filter((e) => e?.id && !isEmpty(e.cards)).map((e) => `named-exile:${e.id}`),
    ];
    const companions = (game.companion ?? []).map((c) => `companion:${c.name}`);
    const added = [
      ...live.filter((id) => !shown.current.has(id)),
      // a closed revealed window opens again while the game still shows its cards
      ...next.filter((w) => !before.some((b) => b.id === w.id)).map((w) => w.id),
      ...companions.filter((id) => !shown.current.has(id)),
    ];
    shown.current = new Set([...live, ...companions]);
    const focus = added.at(-1);
    if (focus) table.showZone(focus);
  }, [game]);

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
};
/** zones with more cards than this get a filter box */
const FILTER_FROM = 8;

export interface ZoneOption {
  id: string;
  kind: ZoneKind;
  owner: string;
  zone: string;
  cards: CardsView;
  /** revealed and looked-at cards are kept until closed here */
  closable: boolean;
}

/**
 * Every zone the player can look at, grouped by owner: graveyards, exiles, command zones, own sideboard, a
 * visible top of library, then named exile zones, what the game has revealed or let them look at, and companions.
 */
export function zoneOptions(
  game: GameView | null,
  windows: StaleWindow[],
  myId: string | null,
): ZoneOption[] {
  if (!game) return [];
  const out: ZoneOption[] = [];
  const add = (id: string, kind: ZoneKind, owner: string, zone: string, cards: CardsView | undefined) =>
    out.push({
      id,
      kind,
      owner,
      zone,
      cards: cards ?? {},
      closable: kind === 'revealed' || kind === 'lookedAt',
    });
  for (const p of game.players) {
    const own = (kind: ZoneKind, zone: string, cards: CardsView | undefined) =>
      add(`${kind}:${p.playerId}`, kind, p.name, zone, cards);
    own('graveyard', 'Graveyard', p.graveyard);
    own('exile', 'Exile', p.exile);
    if ((p.commandList ?? []).length)
      own(
        'command',
        'Command zone',
        Object.fromEntries(p.commandList.map((o) => [String(o.id), o as never])),
      );
    if (p.playerId === myId && !isEmpty(p.sideboard)) own('sideboard', 'Outside the game', p.sideboard);
    if (p.topCard) own('library', 'Top of library', { [p.topCard.id]: p.topCard });
  }
  // a named exile zone the server keeps after it empties (e.g. after Norin the Wary returns) is not listed
  for (const e of game.exiles ?? [])
    if (e?.id && !isEmpty(e.cards)) add(`named-exile:${e.id}`, 'named-exile', e.name, '', e.cards);
  for (const w of windows)
    add(w.id, w.kind, w.source, w.kind === 'revealed' ? 'Revealed' : 'Looked at', w.cards);
  for (const c of game.companion ?? []) add(`companion:${c.name}`, 'companion', c.name, '', c.cards);
  return out;
}

/** The Zones tab: a dropdown naming the zone on show, an optional filter, then its cards as a grid. */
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
  const cards = q
    ? all.filter((c) =>
        [c.name, ...(c.cardTypes ?? []), ...(c.subTypes ?? []), ...(c.rules ?? [])]
          .join(' ')
          .toLowerCase()
          .includes(q),
      )
    : all;
  const Icon = ICONS[current.kind];
  const owners = [...new Set(options.map((o) => o.owner))];

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <div className="min-w-0 flex-1">
          <DropdownMenu
            align="start"
            trigger={
              <button
                type="button"
                aria-label="Choose a zone to view"
                className="flex h-9 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px] font-medium text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)] transition-colors hover:bg-white/6"
              >
                <Icon className="size-4 shrink-0 text-fg-2" />
                <span className="min-w-0 flex-1 truncate">
                  {current.owner}
                  {current.zone ? <span className="text-fg-2"> · {current.zone}</span> : null}
                </span>
                <span className="tabular rounded-[5px] bg-white/[0.08] px-1.5 text-[11px] leading-[18px] font-semibold text-fg-2">
                  {all.length}
                </span>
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
                        shortcut={String(Object.keys(o.cards ?? {}).length)}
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
        </div>
        {/* revealed and looked-at windows keep their last content until closed here (§2.2 step 8) */}
        {current.closable ? (
          <Tooltip content="Close this window. It opens again if the game shows these cards again.">
            <button
              type="button"
              aria-label={`Close ${current.owner}`}
              onClick={() => useTable.getState().closeWindow(current.id)}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg text-fg-2 shadow-[inset_0_0_0_1px_var(--color-line-strong)] transition-colors hover:bg-white/6 hover:text-fg"
            >
              <X className="size-4" />
            </button>
          </Tooltip>
        ) : null}
      </div>
      {all.length > FILTER_FROM ? (
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Filter by name, type or text"
          label={`Filter ${current.owner} ${current.zone}`}
        />
      ) : null}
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
