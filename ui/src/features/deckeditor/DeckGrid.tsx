/**
 * One deck grid (DragCardGrid), as card images or as a deck list:
 * - cards: laid out as the search results are (CardPiles): the chosen sort's groups in sections under pinned
 *   headings, stacked in columns (Piles) or side by side, every copy its own card;
 * - list: sections by the chosen sort (by card type: Creatures, Instants, …), one row per card name with its count
 *   and cost.
 * Each grid has its own sort and view (the old grid's sort box above each). A card: click selects it (in the list,
 * every copy; Ctrl/Cmd adds), double-click acts on one copy (the editor decides: move or remove), dragging moves it,
 * or the selection when it's dragged. Right-click: hide, show the hidden, select the same cards, invert, duplicate.
 */
import clsx from 'clsx';
import { FlipHorizontal2 } from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from 'react';
import { CARD_ROUNDED } from '@/components/mtg/cardGeometry';
import { CardImage } from '@/components/mtg/CardImage';
import { CardPiles } from '@/components/mtg/CardPiles';
import {
  pileSummary,
  sortIntoPiles,
  sortKeysOf,
  type SortableCard,
  type SortKey,
} from '@/components/mtg/cardSort';
import { cardFromPrinting } from '@/components/mtg/simpleCard';
import { ContextItem, ContextMenu, ContextSeparator } from '@/components/ui/menu';
import { paneBg } from '@/components/ui/classes';
import { useKeptScroll } from '@/lib/useKeptScroll';
import type { DeckGridSettings } from '@/state/prefs';
import { lookupPrinting, setNumberKey, useCatalog } from '@/state/catalog';
import { observeSize } from '../game/resize';
import { shortcutOf } from '@/state/hotkeys';
import { otherSideOf, usePreviewSide } from './previewSide';
import { land, launch, pressCard, registerDropTarget, useDeckDrag } from './deckDrag';
import type { DeckCard, Zone } from './editor-store';
import { CardCells, CardTableHeader, CardTableRow, TABLE_HEADER } from './CardTable';
import { ToggleChip, ViewToggle } from './ToolbarControls';

/** the cards a click or drag takes: one card (cards view), or a name's copies (list view) */
interface Group {
  key: string;
  cards: DeckCard[];
}

function groupBy(cards: DeckCard[], keyOf: (c: DeckCard) => string): Group[] {
  const groups = new Map<string, Group>();
  for (const c of cards) {
    const key = keyOf(c);
    const group = groups.get(key);
    if (group) group.cards.push(c);
    else groups.set(key, { key, cards: [c] });
  }
  return [...groups.values()];
}

/** each card with how many of its name the cards have, for the sort by copies (the list's # column) */
function copiesOf(cards: DeckCard[]): Map<DeckCard, SortableCard> {
  const copies = new Map<string, number>();
  for (const c of cards) copies.set(nameKey(c), (copies.get(nameKey(c)) ?? 0) + 1);
  return new Map(cards.map((c) => [c, { ...sortable(c), copies: copies.get(nameKey(c)) }]));
}

const printingKey = (c: DeckCard) => setNumberKey(c.setCode, c.cardNumber);
const nameKey = (c: DeckCard) => sortable(c).name || printingKey(c);

/** a card the catalog does not know still shows (and sorts) under a blank name, so it is never lost */
const sortable = (c: DeckCard): SortableCard =>
  lookupPrinting(c.setCode, c.cardNumber) ?? {
    name: '',
    manaCost: '',
    manaValue: 0,
    types: [],
    supertypes: [],
    rules: [],
    rarity: null,
    colors: '',
    set: c.setCode,
    number: c.cardNumber,
  };

/** a validator names split and double-faced cards either way: the face, or "A // B" */
const matchesName = (card: SortableCard, names: ReadonlySet<string>) => {
  const other = 'otherSide' in card ? (card.otherSide as string | null) : null;
  return names.has(card.name) || (!!other && names.has(`${card.name} // ${other}`));
};

const viewOf = (c: DeckCard) => cardFromPrinting(c.setCode, c.cardNumber);

export function DeckGrid({
  zone,
  title,
  cards,
  hiddenCount,
  settings,
  onSettings,
  cardWidth,
  readOnly = false,
  scrollKey = null,
  onMove,
  onActivate,
  onDuplicate,
  onHide,
  onShowHidden,
  onHover,
  onPick,
  selectNames,
  headerHeight,
  onHeaderHeight,
}: {
  zone: Zone;
  title: string;
  /** the cards on show (hidden ones left out) */
  cards: DeckCard[];
  hiddenCount: number;
  /** this grid's sort and view */
  settings: DeckGridSettings;
  onSettings: (settings: DeckGridSettings) => void;
  cardWidth: number;
  readOnly?: boolean;
  /** where its scroll place is kept, so it opens where it was left */
  scrollKey?: string | null;
  /** cards dropped here from the other grid, to move into this one */
  onMove: (ids: string[]) => void;
  /** a double-click (Alt held or not): the editor decides by mode */
  onActivate: (id: string, alt: boolean) => void;
  /** free mode's "Duplicate selected cards" */
  onDuplicate?: (ids: string[]) => void;
  onHide: (ids: string[]) => void;
  onShowHidden: () => void;
  onHover: (card: DeckCard | null) => void;
  /** the clicked card, or null when a click lands on no card */
  onPick: (card: DeckCard | null) => void;
  /** select exactly the cards with these names (a legality label's); a new seq applies it again */
  selectNames?: { names: string[]; seq: number } | null;
  /** side by side, both grids' headers take the taller one's height, so their cards start on the same line */
  headerHeight?: number;
  /** this header's own height (its rows as they wrap), for headerHeight */
  onHeaderHeight?: (px: number) => void;
}) {
  useCatalog((s) => s.status); // re-sort once the card data arrives
  const headerRows = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = headerRows.current;
    if (!el || !onHeaderHeight) return;
    const report = () => onHeaderHeight(el.offsetHeight);
    report();
    return observeSize(el, report);
  }, [onHeaderHeight]);
  const { view } = settings;
  // grids saved before the Piles option have none: piled, as they were
  const piles = settings.piles ?? true;
  // set from the list's column headers; the cards view piles by the first key
  const sort = useMemo(
    () => sortKeysOf({ sort: settings.sort, sortBy: settings.sortBy, descending: settings.descending }),
    [settings.sort, settings.sortBy, settings.descending],
  );
  const setSort = (next: SortKey[]) => onSettings({ ...settings, sort: next });
  const scroll = useKeptScroll<HTMLDivElement>(scrollKey);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  /** the card right-clicked for the menu (null: the grid's empty space) */
  const [menuCard, setMenuCard] = useState<DeckCard | null>(null);
  // a drag from the other grid is over this one; this grid's own dragged cards dim where they are
  const over = useDeckDrag((s) => !readOnly && !!s.drag && s.drag.from !== zone && s.drag.over === zone);
  const draggingIds = useDeckDrag((s) => (s.drag?.from === zone ? s.drag.ids : null));
  useEffect(() => (readOnly ? undefined : registerDropTarget(zone, onMove)), [zone, onMove, readOnly]);
  // a new request replaces the selection (adjusting state while rendering, not in an effect)
  const [appliedSeq, setAppliedSeq] = useState(selectNames?.seq ?? 0);
  if (selectNames && selectNames.seq !== appliedSeq) {
    setAppliedSeq(selectNames.seq);
    const names = new Set(selectNames.names);
    setSelected(new Set(cards.filter((c) => matchesName(sortable(c), names)).map((c) => c.id)));
  }
  // by printing first: the sorts are stable, so copies of a printing stay together whatever the sort
  const ordered = useMemo(
    () =>
      [...cards].sort(
        (a, b) =>
          a.setCode.localeCompare(b.setCode) ||
          a.cardNumber.localeCompare(b.cardNumber, undefined, { numeric: true }),
      ),
    [cards],
  );
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c] as const)), [cards]);
  // sorting by copies (the list's # column) needs each card's count of its name; else the catalog's card as it is
  const byCopies = sort.some((k) => k.by === 'Copies');
  const withCopies = useMemo(() => (byCopies ? copiesOf(cards) : null), [byCopies, cards]);
  // the sort's piles, worked out once for whichever view shows them
  const sorted = useMemo(
    () => sortIntoPiles(ordered, (c: DeckCard) => withCopies?.get(c) ?? sortable(c), sort, true),
    [ordered, withCopies, sort],
  );
  const live = [...selected].filter((id) => byId.has(id));

  const isSelected = (g: Group) => g.cards.some((c) => selected.has(c.id));
  /** click: just this card's copies; Ctrl/Cmd: add them, or take them out again */
  const click = (g: Group, add: boolean) => {
    const removing = add && g.cards.every((c) => selected.has(c.id));
    onPick(removing ? null : g.cards[0]!);
    setSelected((s) => {
      const ids = g.cards.map((c) => c.id);
      if (!add) return new Set(ids);
      const next = new Set(s);
      const all = ids.every((id) => next.has(id));
      for (const id of ids) {
        if (all) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };
  /** one copy (the last), or the whole selection when the card is part of it */
  const one = (g: Group) => g.cards[g.cards.length - 1]!;
  const dragged = (g: Group) => (isSelected(g) ? live : [one(g).id]);
  const sameAs = () => {
    const names = new Set(live.map((id) => sortable(byId.get(id)!).name));
    setSelected(new Set(cards.filter((c) => names.has(sortable(c).name)).map((c) => c.id)));
  };
  /** what every card or row does with the mouse */
  const handlers = (g: Group) => ({
    // our own drag (deckDrag): the browser's would snapshot the overlapping copies too
    onPointerDown: (e: React.PointerEvent<HTMLElement>) =>
      readOnly ? undefined : pressCard(e, zone, viewOf(one(g)), () => dragged(g)),
    onDragStart: (e: React.DragEvent) => e.preventDefault(),
    'data-card': '',
    // passing over cards with a dragged one doesn't change the preview
    onMouseEnter: () => (useDeckDrag.getState().drag ? undefined : onHover(g.cards[0]!)),
    // the gaps between cards show the clicked card again
    onMouseLeave: () => onHover(null),
    onClick: (e: MouseEvent) => click(g, e.ctrlKey || e.metaKey),
    onDoubleClick: (e: MouseEvent) => {
      if (readOnly) return;
      launch([one(g).id]); // if it moves to the other grid, it flies there
      onActivate(one(g).id, e.altKey);
    },
    onContextMenu: () => {
      setMenuCard(one(g));
      if (!isSelected(g)) click(g, false);
    },
  });

  const empty = (
    <p className="flex h-full min-h-24 items-center justify-center px-6 text-center text-sm text-fg-muted">
      {readOnly ? 'No cards.' : 'No cards. Double-click or drag cards here.'}
    </p>
  );

  // the cards view: laid out as the search results are (CardPiles), the sort's groups in sections under pinned
  // headings, stacked in columns with Piles on, side by side with it off
  const cardsView = () => (
    <CardPiles
      piles={sorted}
      stacked={piles}
      keyOf={(c) => c.id}
      cardWidth={cardWidth}
      empty={empty}
      renderCard={(c) => {
        const g = { key: c.id, cards: [c] };
        return (
          <div
            ref={(el) => land(c.id, el)}
            data-deck-card={c.id}
            {...handlers(g)}
            className={clsx(
              'size-full cursor-pointer transition-opacity duration-200',
              CARD_ROUNDED,
              draggingIds?.includes(c.id) && 'opacity-35',
              isSelected(g)
                ? 'shadow-[0_0_0_2px_var(--color-accent),0_4px_12px_rgba(0,0,0,0.5)]'
                : 'shadow-card',
            )}
          >
            <CardImage
              card={viewOf(c)}
              displayWidth={cardWidth}
              priority="high"
              shaped
              className="size-full"
            />
          </div>
        );
      }}
    />
  );

  // the list view: the search results' table (CardTable), in the sort's order, a row per card name with its count
  const listView = () => {
    const groups = groupBy(
      sorted.flatMap((pile) => pile.cards),
      nameKey,
    );
    if (!groups.length) return empty;
    return (
      // as wide as the headings over it
      <div className="min-w-[64rem]">
        {groups.map((g) => (
          <CardTableRow
            key={g.key}
            counted
            selected={isSelected(g)}
            {...handlers(g)}
            className="cursor-pointer"
          >
            <CardCells card={sortable(g.cards[0]!)} count={g.cards.length} />
          </CardTableRow>
        ))}
      </div>
    );
  };

  return (
    <section
      aria-label={title}
      data-deck-zone={readOnly ? undefined : zone}
      className={clsx(
        // the tint changes at once (its pinned headers can't fade with it), the outline fades
        'flex min-h-0 min-w-0 flex-1 flex-col transition-shadow',
        // the pane's tint, which its pinned headers take on too (paneBg)
        over &&
          'bg-accent/[0.06] shadow-[inset_0_0_0_2px_var(--color-accent)] [--pane-tint:color-mix(in_srgb,var(--color-accent)_6%,transparent)]',
      )}
    >
      <header className="shrink-0 px-4 pt-2.5 pb-2">
        <div style={{ minHeight: headerHeight }}>
          <div ref={headerRows} className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="font-display text-base leading-6 font-semibold tracking-wide text-fg">{title}</h2>
            <span className="tabular text-sm text-fg-muted">
              {pileSummary(cards.length + hiddenCount, cards.map(sortable))}
              {hiddenCount ? ` · ${hiddenCount} hidden` : ''}
            </span>
            {/* the controls always on their own line under the title, from the left */}
            <span aria-hidden className="basis-full" />
            <div className="flex flex-wrap items-center gap-2">
              <ViewToggle<'cards' | 'list'>
                value={view}
                list="list"
                cards="cards"
                onChange={(v) => onSettings({ ...settings, view: v })}
              />
              {/* the cards' option; kept in place (hidden) over the list, so switching views moves nothing */}
              <ToggleChip
                on={piles}
                hidden={view !== 'cards'}
                onClick={() => onSettings({ ...settings, piles: !piles })}
              >
                Piles
              </ToggleChip>
            </div>
          </div>
        </div>
      </header>
      <ContextMenu
        trigger={
          <div
            ref={scroll.ref}
            onScroll={scroll.onScroll}
            className="min-h-0 flex-1 overflow-auto px-4 pb-4"
            // before a card's own handler names the card under the pointer
            onContextMenuCapture={() => setMenuCard(null)}
            onMouseLeave={() => onHover(null)}
            onClick={(e) => {
              if ((e.target as Element).closest('[data-card]')) return;
              setSelected(new Set());
              onPick(null);
            }}
          >
            {/* the column headings over the list and the cards alike, pinned: they sort both (the cards' piles are
                the first key's), and switching views moves nothing. Wide enough for the names; a narrow pane
                scrolls sideways */}
            <CardTableHeader
              counted
              sort={sort}
              onSort={setSort}
              className={clsx('sticky top-0 z-20 min-w-[64rem]', paneBg)}
            />
            {view === 'list' ? (
              listView()
            ) : (
              // the piles' headings pin under the column headings
              <div style={{ '--pinned-top': `${TABLE_HEADER}px` } as CSSProperties}>{cardsView()}</div>
            )}
          </div>
        }
      >
        <ContextItem
          disabled={readOnly || !live.length}
          reason={readOnly ? "You're only viewing this deck" : 'Select some cards first'}
          onSelect={() => onHide(live)}
        >
          {zone === 'main' ? 'Hide (hidden in sideboard)' : 'Hide'}
        </ContextItem>
        <ContextItem disabled={!hiddenCount} reason="No cards are hidden" onSelect={onShowHidden}>
          Show all hidden cards
        </ContextItem>
        <ContextSeparator />
        <ContextItem disabled={!live.length} reason="Select a card first" onSelect={sameAs}>
          Select same cards
        </ContextItem>
        <ContextItem
          onSelect={() => setSelected(new Set(cards.filter((c) => !selected.has(c.id)).map((c) => c.id)))}
        >
          Invert selection
        </ContextItem>
        {onDuplicate ? (
          <>
            <ContextSeparator />
            <ContextItem
              disabled={!live.length}
              reason="Select some cards first"
              onSelect={() => onDuplicate(live)}
            >
              Duplicate selected cards
            </ContextItem>
          </>
        ) : null}
        <FlipItem card={menuCard} />
      </ContextMenu>
    </section>
  );
}

/** the right-clicked card's preview flipped to its other side (and back), when it has one */
function FlipItem({ card }: { card: DeckCard | null }) {
  const key = card ? setNumberKey(card.setCode, card.cardNumber) : null;
  const turned = usePreviewSide((s) => !!key && s.turned === key);
  const printing = card ? lookupPrinting(card.setCode, card.cardNumber) : undefined;
  const other = otherSideOf(printing);
  if (!key || !other) return null;
  return (
    <>
      <ContextSeparator />
      <ContextItem
        icon={<FlipHorizontal2 />}
        shortcut={shortcutOf('editorFlipPreview')}
        onSelect={() => usePreviewSide.getState().toggle(key)}
      >
        {turned ? `Flip preview back to ${printing?.name}` : `Flip preview to ${other}`}
      </ContextItem>
    </>
  );
}
