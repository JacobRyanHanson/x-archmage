/**
 * One deck grid (DragCardGrid), as card images or as a deck list:
 * - cards: columns by the chosen sort (creatures optionally in a first row), every copy its own card, copies of a
 *   printing in a tighter pile;
 * - list: sections by the chosen sort (by card type: Creatures, Instants, …), one row per card name with its count
 *   and cost.
 * Each grid has its own sort and view (the old grid's sort box above each). A card: click selects it (in the list,
 * every copy; Ctrl/Cmd adds), double-click acts on one copy (the editor decides: move or remove), dragging moves it,
 * or the selection when it's dragged. Right-click: hide, show the hidden, select the same cards, invert, duplicate.
 */
import clsx from 'clsx';
import { FlipHorizontal2 } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { CARD_ROUNDED, cardHeight } from '@/components/mtg/cardGeometry';
import { CardImage } from '@/components/mtg/CardImage';
import { ManaCost, RichText } from '@/components/mtg/RichText';
import {
  GRID_SORTS,
  pileSummary,
  sortIntoGrid,
  sortIntoPiles,
  type SortableCard,
  type SortBy,
} from '@/components/mtg/cardSort';
import { cardFromPrinting } from '@/components/mtg/simpleCard';
import { ContextItem, ContextMenu, ContextSeparator } from '@/components/ui/menu';
import { toolbarSelect } from '@/components/ui/classes';
import { Select, Tooltip } from '@/components/ui/primitives';
import type { DeckGridSettings } from '@/state/prefs';
import { lookupPrinting, setNumberKey, useCatalog } from '@/state/catalog';
import { observeSize } from '../game/resize';
import { shortcutOf } from '@/state/hotkeys';
import { otherSideOf, usePreviewSide } from './previewSide';
import { land, launch, pressCard, registerDropTarget, useDeckDrag } from './deckDrag';
import type { DeckCard, Zone } from './editor-store';
import { SortDirection, ToggleChip, ViewToggle } from './ToolbarControls';

/** how much of each card in a column shows above the next: the name bar */
const STACK_SHOW = 0.15;
/** another copy of the card above: a thinner edge, so a pile reads as one card's copies */
const COPY_SHOW = 0.075;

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

const printingKey = (c: DeckCard) => setNumberKey(c.setCode, c.cardNumber);
const nameKey = (c: DeckCard) => sortable(c).name || printingKey(c);

/** the list's sections by card type, a card in the first that fits */
const SECTIONS: [string, string | null][] = [
  ['Creatures', 'Creature'],
  ['Planeswalkers', 'Planeswalker'],
  ['Battles', 'Battle'],
  ['Instants', 'Instant'],
  ['Sorceries', 'Sorcery'],
  ['Artifacts', 'Artifact'],
  ['Enchantments', 'Enchantment'],
  ['Lands', 'Land'],
  ['Other', null],
];

interface Section {
  title: string;
  count: number;
  groups: Group[];
}

/** by card type: the list's own sections; another sort: its categories, in its order */
function listSections(cards: DeckCard[], sortBy: SortBy, descending: boolean): Section[] {
  if (sortBy !== 'Card Type') {
    return sortIntoPiles(cards, sortable, sortBy, sortBy !== 'Unsorted', descending).map((pile) => ({
      title: pile.category || 'Cards',
      count: pile.cards.length,
      groups: groupBy(pile.cards, nameKey),
    }));
  }
  const byMana = [...cards].sort((a, b) => {
    const x = sortable(a);
    const y = sortable(b);
    return x.manaValue - y.manaValue || x.name.localeCompare(y.name);
  });
  const placed = new Set<string>();
  const sections = SECTIONS.flatMap(([title, type]) => {
    const mine = byMana.filter(
      (c) => !placed.has(c.id) && (type === null || sortable(c).types.includes(type)),
    );
    for (const c of mine) placed.add(c.id);
    return mine.length ? [{ title, count: mine.length, groups: groupBy(mine, nameKey) }] : [];
  });
  return descending ? sections.reverse() : sections;
}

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
  const { sortBy, view } = settings;
  // grids saved before the Piles option have none: piled, as they were
  const piles = settings.piles ?? true;
  const descending = settings.descending ?? false;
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
  const height = cardHeight(cardWidth);
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c] as const)), [cards]);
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

  const cardsView = () => {
    if (!piles) {
      const flat = sortIntoPiles(ordered, sortable, sortBy, false, descending)[0]?.cards ?? [];
      if (!flat.length) return empty;
      // side by side in the sort's order, wrapping as the search results do
      return (
        <div className="flex flex-wrap gap-2">
          {flat.map((c) => {
            const g = { key: c.id, cards: [c] };
            return (
              <div
                key={c.id}
                ref={(el) => land(c.id, el)}
                data-deck-card={c.id}
                {...handlers(g)}
                className={clsx(
                  'relative cursor-pointer transition-opacity duration-200',
                  CARD_ROUNDED,
                  draggingIds?.includes(c.id) && 'opacity-35',
                  isSelected(g)
                    ? 'shadow-[0_0_0_2px_var(--color-accent),0_4px_12px_rgba(0,0,0,0.5)]'
                    : 'shadow-card',
                )}
                style={{ width: cardWidth, height }}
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
          })}
        </div>
      );
    }
    const grid = sortIntoGrid(ordered, sortable, sortBy, descending);
    if (!grid.rows.length) return empty;
    return (
      <div className="flex flex-col gap-4">
        {grid.rows.map((row, r) => (
          <div key={r} className="flex items-start gap-3">
            {row.map((stack, col) => {
              // each card's top: a full name bar below a different card, a thin edge below another copy
              const tops: number[] = [];
              let y = 0;
              stack.forEach((c, i) => {
                if (i) y += height * (printingKey(c) === printingKey(stack[i - 1]!) ? COPY_SHOW : STACK_SHOW);
                tops.push(y);
              });
              const total = grid.rows.reduce((n, rr) => n + (rr[col]?.length ?? 0), 0);
              return (
                <div key={grid.columns[col] ?? col} className="shrink-0" style={{ width: cardWidth }}>
                  {r === 0 ? (
                    <div className="mb-2 flex h-5 items-center gap-1.5 text-xs text-fg-2">
                      <span className="min-w-0 truncate font-medium">
                        {grid.columns[col] ? <RichText text={grid.columns[col]} /> : 'Cards'}
                      </span>
                      <span className="tabular shrink-0 rounded-full bg-white/8 px-1.5 text-[11px] font-semibold text-fg">
                        {total}
                      </span>
                    </div>
                  ) : null}
                  <div className="relative" style={{ height: stack.length ? tops.at(-1)! + height : 0 }}>
                    {stack.map((c, i) => {
                      const g = { key: c.id, cards: [c] };
                      return (
                        <div
                          key={c.id}
                          ref={(el) => land(c.id, el)}
                          data-deck-card={c.id}
                          {...handlers(g)}
                          className={clsx(
                            // a stack closing or opening around a moved card slides rather than jumps
                            'absolute left-0 cursor-pointer transition-[top,opacity] duration-200 ease-[var(--ease-standard)]',
                            CARD_ROUNDED,
                            draggingIds?.includes(c.id) && 'opacity-35',
                            isSelected(g)
                              ? 'shadow-[0_0_0_2px_var(--color-accent),0_4px_12px_rgba(0,0,0,0.5)]'
                              : 'shadow-[0_-1px_0_rgba(0,0,0,0.55),0_2px_6px_rgba(0,0,0,0.45)]',
                          )}
                          style={{ top: tops[i], width: cardWidth, height }}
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
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
    );
  };

  const listView = () => {
    const sections = listSections(ordered, sortBy, descending);
    if (!sections.length) return empty;
    return (
      // sections flow into as many columns as fit, each headed as the cards view's columns are
      <div className="columns-[16rem] gap-8">
        {sections.map((section) => (
          <section key={section.title} className="mb-5 break-inside-avoid">
            <header className="mb-1 flex h-6 items-center gap-1.5 border-b border-line/70 px-1.5 text-xs text-fg-2">
              <span className="min-w-0 truncate font-medium">
                <RichText text={section.title} />
              </span>
              <span className="tabular shrink-0 rounded-full bg-white/8 px-1.5 text-[11px] font-semibold text-fg">
                {section.count}
              </span>
            </header>
            <ul>
              {section.groups.map((g) => {
                const card = sortable(g.cards[0]!);
                return (
                  <li
                    key={g.key}
                    {...handlers(g)}
                    className={clsx(
                      'flex h-7 cursor-pointer items-center gap-2 rounded-sm px-1.5 text-[13px]',
                      isSelected(g)
                        ? 'bg-accent/15 text-fg'
                        : 'text-fg-2 hover:bg-white/[0.04] hover:text-fg',
                    )}
                  >
                    <span className="tabular w-6 shrink-0 text-right text-xs text-fg-muted">
                      {g.cards.length}×
                    </span>
                    <Tooltip whenTruncated content={card.name || 'Unknown card'}>
                      <span className="min-w-0 flex-1 truncate">{card.name || 'Unknown card'}</span>
                    </Tooltip>
                    {card.manaCost ? <ManaCost cost={card.manaCost} size="sm" className="shrink-0" /> : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    );
  };

  return (
    <section
      aria-label={title}
      data-deck-zone={readOnly ? undefined : zone}
      className={clsx(
        'flex min-h-0 min-w-0 flex-1 flex-col transition-[background-color,box-shadow]',
        over && 'bg-accent/[0.06] shadow-[inset_0_0_0_2px_var(--color-accent)]',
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
              <Select<SortBy>
                value={sortBy}
                onChange={(v) => onSettings({ ...settings, sortBy: v })}
                options={GRID_SORTS}
                ariaLabel={`Sort the ${title.toLowerCase()} by`}
                className={toolbarSelect}
              />
              <SortDirection
                descending={descending}
                onChange={(d) => onSettings({ ...settings, descending: d })}
              />
              <ViewToggle<'cards' | 'list'>
                value={view}
                list="list"
                cards="cards"
                onChange={(v) => onSettings({ ...settings, view: v })}
              />
              {view === 'cards' ? (
                <ToggleChip on={piles} onClick={() => onSettings({ ...settings, piles: !piles })}>
                  Piles
                </ToggleChip>
              ) : null}
            </div>
          </div>
        </div>
      </header>
      <ContextMenu
        trigger={
          <div
            className="min-h-0 flex-1 overflow-auto px-4 pt-1 pb-4"
            // before a card's own handler names the card under the pointer
            onContextMenuCapture={() => setMenuCard(null)}
            onMouseLeave={() => onHover(null)}
            onClick={(e) => {
              if ((e.target as Element).closest('[data-card]')) return;
              setSelected(new Set());
              onPick(null);
            }}
          >
            {view === 'list' ? listView() : cardsView()}
          </div>
        }
      >
        <ContextItem disabled={readOnly || !live.length} onSelect={() => onHide(live)}>
          {zone === 'main' ? 'Hide (hidden in sideboard)' : 'Hide'}
        </ContextItem>
        <ContextItem disabled={!hiddenCount} onSelect={onShowHidden}>
          Show all hidden cards
        </ContextItem>
        <ContextSeparator />
        <ContextItem disabled={!live.length} onSelect={sameAs}>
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
            <ContextItem disabled={!live.length} onSelect={() => onDuplicate(live)}>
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
