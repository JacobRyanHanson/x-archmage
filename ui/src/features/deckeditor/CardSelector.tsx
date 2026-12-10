/**
 * The deck editor's card search (CardSelector, docs/spec/client-behavior.md §5.5): colour, type and rarity toggles
 * (Alt-click keeps only that one, Ctrl-click all the others), a set or format (or several), Penny Dreadful, and a
 * text search over names, sub/supertypes and rules. Results show as a list or, up to 350, as cards. Double-click
 * adds a copy to the deck, Alt+double-click to the sideboard. "Open booster" opens a booster of the chosen set and
 * searches the opened cards instead, until "Clear".
 */
import clsx from 'clsx';
import { Eraser, PackageOpen, Search, X } from 'lucide-react';
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { bridgeApi, errorMessage } from '@/bridge/client';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { useShallow } from 'zustand/react/shallow';
import { CARD_ROUNDED } from '@/components/mtg/cardGeometry';
import { CardImage } from '@/components/mtg/CardImage';
import { CardPiles } from '@/components/mtg/CardPiles';
import { MANA_BY_LETTER } from '@/components/mtg/manaColors';
import { ManaCost } from '@/components/mtg/RichText';
import { cardFromPrinting } from '@/components/mtg/simpleCard';
import { sortIntoPiles, sortKeysOf, type SortBy, type SortKey } from '@/components/mtg/cardSort';
import { CARD_TYPE_ICONS } from '@/components/mtg/cardTypeIconPaths';
import { TypeIcon } from '@/components/mtg/TypeIcon';
import { Button, Switch, Tooltip } from '@/components/ui/primitives';
import { useApp } from '@/state/app';
import { lookupPrinting, setNumberKey, useCatalog, type CatalogCard } from '@/state/catalog';
import { useKeptScroll } from '@/lib/useKeptScroll';
import { usePrefs } from '@/state/prefs';
import {
  ALL_FILTERS,
  COLORS,
  RARITIES,
  TYPES,
  typingSearch,
  type ColorKey,
  type RarityKey,
  type SearchFilters,
  type TypeKey,
} from './cardSearch';
import type { Zone } from './editor-store';
import { ALL_SETS, setCodesOf, useFormats } from './formats';
import { SetPicker } from './SetPicker';
import { CardCells, CardTableHeader, CardTableRow, TABLE_ROW } from './CardTable';
import { pressCard } from './deckDrag';
import { ToggleChip, ViewToggle } from './ToolbarControls';

let pennyCache: Set<string> | null = null;

/**
 * Opened boosters (the old selector's limited mode): kept while the editor is away, like the free editor itself.
 * Each opened card is its own copy, so two of a printing are two results.
 */
const useBoosters = create<{ pool: CatalogCard[] | null; opening: boolean }>(() => ({
  pool: null,
  opening: false,
}));

/** the search's filters, text and layout: kept while the editor is away, a reload too, so it opens as it was left */
interface SearchState {
  colors: ColorKey[];
  types: TypeKey[];
  rarities: RarityKey[];
  chosen: string[];
  text: string;
  /** the results' sort, from the list's column headers (sortKeysOf reads the one sort kept before) */
  sort?: SortKey[];
  sortBy: SortBy;
  piles: boolean;
  descending: boolean;
}
const useSearch = create<SearchState>()(
  persist(
    (): SearchState => ({
      colors: [...COLORS],
      types: [...TYPES],
      rarities: [...RARITIES],
      chosen: [ALL_SETS],
      text: '',
      sortBy: 'Color',
      piles: true,
      descending: false,
    }),
    { name: 'archmage.deckSearch' },
  ),
);
const keep =
  <K extends keyof SearchState>(key: K) =>
  (value: SearchState[K]) =>
    useSearch.setState({ [key]: value });
const setColors = keep('colors');
const setTypes = keep('types');
const setRarities = keep('rarities');
const setChosen = keep('chosen');
const setText = keep('text');
const setSort = keep('sort');
const setPiles = keep('piles');

const poolKeys = new WeakMap<CatalogCard, string>();
let poolSeq = 0;

async function openBooster(setCodes: string[]): Promise<void> {
  if (setCodes.length !== 1) {
    useApp
      .getState()
      .showMessage('Open booster', 'An expansion set must be selected to be able to generate a booster.');
    return;
  }
  useBoosters.setState({ opening: true });
  try {
    const booster = await bridgeApi<{ setCode: string; cardNumber: string }[] | null>(
      'openBooster',
      setCodes[0],
    );
    if (!booster) return;
    const opened = booster.flatMap((p) => {
      const known = lookupPrinting(p.setCode, p.cardNumber);
      if (!known) return [];
      const copy = { ...known };
      poolKeys.set(copy, `pool${poolSeq++}`);
      return [copy];
    });
    // boosters accumulate until Clear
    useBoosters.setState((s) => ({ pool: [...(s.pool ?? []), ...opened] }));
  } catch (err) {
    useApp.getState().showMessage('Open booster', errorMessage(err));
  } finally {
    useBoosters.setState({ opening: false });
  }
}

const keyOf = (c: CatalogCard) => poolKeys.get(c) ?? setNumberKey(c.set, c.number);
const viewOf = (c: CatalogCard) => cardFromPrinting(c.set, c.number);
/** a result pressed: dragged onto the deck or the sideboard, it is added there */
const dragOut = (
  e: React.PointerEvent<HTMLElement>,
  c: CatalogCard,
  onAdd: (card: CatalogCard, zone: Zone) => void,
) =>
  pressCard(
    e,
    'search',
    viewOf(c),
    () => [],
    (to) => onAdd(c, to),
  );

/** the colour toggles' names, by letter */
const COLOR_NAMES = Object.fromEntries(COLORS.map((c) => [c, MANA_BY_LETTER[c]!.name])) as Record<
  ColorKey,
  string
>;

export function CardSelector({
  onAdd,
  onHover,
  onPick,
}: {
  onAdd: (card: CatalogCard, zone: Zone) => void;
  onHover: (card: CatalogCard | null) => void;
  /** the clicked card, or null when a click lands on no card */
  onPick: (card: CatalogCard | null) => void;
}) {
  const catalog = useCatalog((s) => s.cards);
  const status = useCatalog((s) => s.status);
  const prefs = usePrefs(
    useShallow((s) => ({
      deckEditorSearchNames: s.deckEditorSearchNames,
      deckEditorSearchTypes: s.deckEditorSearchTypes,
      deckEditorSearchRules: s.deckEditorSearchRules,
      deckEditorSearchUnique: s.deckEditorSearchUnique,
      deckEditorSearchView: s.deckEditorSearchView,
      set: s.set,
    })),
  );
  const pool = useBoosters((s) => s.pool);
  const opening = useBoosters((s) => s.opening);
  const { colors, types, rarities, chosen, text, piles } = useSearch();
  const savedSort = useSearch((s) => s.sort);
  const sortBy = useSearch((s) => s.sortBy);
  const descending = useSearch((s) => s.descending);
  const sort = useMemo(
    () => sortKeysOf({ sort: savedSort, sortBy, descending }),
    [savedSort, sortBy, descending],
  );
  const formats = useFormats();
  const [penny, setPenny] = useState(false);
  const [pennyNames, setPennyNames] = useState<Set<string> | null>(pennyCache);
  const [selected, setSelected] = useState<string | null>(null);
  const pick = (card: CatalogCard | null) => {
    setSelected(card ? keyOf(card) : null);
    onPick(card);
  };
  const [search] = useState(typingSearch);
  const cardsScroll = useKeptScroll<HTMLDivElement>('search:cards');

  useEffect(() => {
    if (!penny || pennyCache) return;
    void bridgeApi<string[]>('pennyDreadfulNames').then((names) => {
      pennyCache = new Set(names);
      setPennyNames(pennyCache);
    });
  }, [penny]);

  const setCodes = useMemo(() => setCodesOf(formats, chosen), [formats, chosen]);
  const filters: SearchFilters = {
    ...ALL_FILTERS,
    colors,
    types,
    rarities,
    setCodes,
    pennyOnly: penny,
    text: useDeferredValue(text),
    inNames: prefs.deckEditorSearchNames,
    inTypes: prefs.deckEditorSearchTypes,
    inRules: prefs.deckEditorSearchRules,
    unique: prefs.deckEditorSearchUnique,
  };
  const key = JSON.stringify(filters);
  const results = useMemo(
    () =>
      pool
        ? search(pool, filters, null, true)
        : penny && !pennyNames
          ? []
          : search(catalog, filters, pennyNames),
    // filters is rebuilt each render; its JSON is the real dependency
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalog, pool, key, pennyNames],
  );
  const view = prefs.deckEditorSearchView;
  // the toggle answers at once; the results follow as soon as they're drawn (a render React may interrupt)
  const shownView = useDeferredValue(view);
  // the cards view draws only what is in view (CardPiles), so it shows any number of results
  // the sort's groups: the cards view's piles or sections, the list their cards in order
  const resultPiles = useMemo(() => sortIntoPiles(results, (c) => c, sort, true), [results, sort]);
  const listed = useMemo(
    () => (shownView === 'list' ? resultPiles.flatMap((p) => p.cards) : results),
    [shownView, resultPiles, results],
  );
  // the list gets the results through a function: React's development build logs every changed prop, and walks a
  // whole array to do it (~1s for the full catalog); a function it logs by name
  const rowsOf = useCallback((from: number, to: number) => listed.slice(from, to), [listed]);

  return (
    <section aria-label="Card search" className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 pt-3 pb-2">
        <ToggleGroup
          label="Colors"
          all={COLORS}
          on={colors}
          set={setColors}
          render={(c) => <ManaCost cost={`{${c}}`} size="sm" />}
          names={COLOR_NAMES}
        />
        <ToggleGroup
          label="Types"
          all={TYPES}
          on={types}
          set={setTypes}
          render={(t) => <TypeIcon paths={CARD_TYPE_ICONS[t]!} />}
          names={TYPE_NAMES}
        />
        {/* the opened boosters ignore rarity and Penny Dreadful, as the old limited mode did */}
        <NotForBoosters pool={!!pool}>
          <div className={clsx(pool && 'opacity-40')}>
            <ToggleGroup
              label="Rarities"
              all={RARITIES}
              on={rarities}
              set={setRarities}
              render={(r) => r[0]}
            />
          </div>
        </NotForBoosters>
        {/* the set with the results' view, its boosters and Penny Dreadful */}
        <div className="flex flex-wrap items-center gap-2">
          <SetPicker formats={formats} chosen={chosen} onChange={setChosen} />
          {/* how the results show: their sort, then list or cards, then the cards view's piles */}
          <div className="flex items-center gap-2">
            <ViewToggle
              value={view}
              list="list"
              cards="grid"
              onChange={(v) => prefs.set('deckEditorSearchView', v)}
            />
            {/* the cards' option; kept in place (hidden) over the list, so switching views moves nothing */}
            <ToggleChip on={piles} hidden={view !== 'grid'} onClick={() => setPiles(!piles)}>
              Piles
            </ToggleChip>
          </div>
          <Tooltip content="Open a booster of the chosen set and search its cards (boosters add up)">
            <Button
              size="sm"
              variant="ghost"
              disabled={opening}
              disabledReason="Opening a booster…"
              onClick={() => void openBooster(setCodes)}
            >
              <PackageOpen className="size-3.5" /> Open booster
            </Button>
          </Tooltip>
          {pool ? (
            <Tooltip content="Put the opened cards away and search every card again">
              <Button size="sm" variant="ghost" onClick={() => useBoosters.setState({ pool: null })}>
                <Eraser className="size-3.5" /> Clear
              </Button>
            </Tooltip>
          ) : null}
          <NotForBoosters pool={!!pool}>
            <label
              className={clsx(
                'flex items-center gap-1.5 text-xs whitespace-nowrap text-fg-muted',
                pool && 'opacity-40',
              )}
            >
              <Switch checked={penny} onChange={setPenny} ariaLabel="Penny Dreadful only" />
              Penny Dreadful
            </label>
          </NotForBoosters>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-2">
        {/* the search and what it looks in */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="relative w-72 max-w-full">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-muted" />
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder='Search, e.g. flying "draw a card"'
              aria-label="Search cards"
              className="h-8 w-full rounded-sm bg-bg-0/60 pr-8 pl-8 text-[13px] text-fg shadow-[inset_0_0_0_1px_var(--color-line)] outline-none placeholder:text-fg-muted focus:shadow-[inset_0_0_0_1px_var(--color-accent)]"
            />
            {text ? (
              <button
                type="button"
                aria-label="Clean"
                onClick={() => setText('')}
                className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded-sm text-fg-muted hover:text-fg"
              >
                <X className="size-3.5" />
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            {(
              [
                ['deckEditorSearchNames', 'Names'],
                ['deckEditorSearchTypes', 'Types'],
                ['deckEditorSearchRules', 'Rules'],
                ['deckEditorSearchUnique', 'Unique'],
              ] as const
            ).map(([pref, label]) => (
              <ToggleChip key={pref} on={prefs[pref]} onClick={() => prefs.set(pref, !prefs[pref])}>
                {label}
              </ToggleChip>
            ))}
            <span className="tabular ml-1 text-xs whitespace-nowrap text-fg-muted">
              {pool
                ? `${results.length} of ${pool.length} opened cards`
                : status === 'ready'
                  ? `${results.length.toLocaleString()} cards`
                  : 'Loading cards…'}
            </span>
          </div>
        </div>
      </div>
      {shownView === 'list' ? (
        <ResultList
          count={results.length}
          rowsOf={rowsOf}
          sort={sort}
          onSort={setSort}
          selected={selected}
          onSelect={pick}
          onAdd={onAdd}
          onHover={onHover}
        />
      ) : (
        <>
          {/* the list's column headings, in the same place: they sort the cards too (the piles are the first key's) */}
          <div className="shrink-0 px-4">
            <CardTableHeader sort={sort} onSort={setSort} />
          </div>
          <div
            ref={cardsScroll.ref}
            onScroll={cardsScroll.onScroll}
            className="min-h-0 flex-1 overflow-auto px-4 pb-4"
            onMouseLeave={() => onHover(null)}
            onClick={(e) => {
              if (!(e.target as Element).closest('[data-card]')) pick(null);
            }}
          >
            <CardPiles
              piles={resultPiles}
              stacked={piles}
              keyOf={keyOf}
              cardWidth={104}
              empty={<p className="py-6 text-sm text-fg-muted">No cards match.</p>}
              renderCard={(c) => (
                <div
                  data-card=""
                  className={clsx(
                    'size-full cursor-pointer',
                    CARD_ROUNDED,
                    selected === keyOf(c) ? 'shadow-[0_0_0_2px_var(--color-accent)]' : 'shadow-card',
                  )}
                  onMouseEnter={() => onHover(c)}
                  onMouseLeave={() => onHover(null)}
                  onClick={() => pick(c)}
                  onDoubleClick={(e) => onAdd(c, e.altKey ? 'side' : 'main')}
                  onPointerDown={(e) => dragOut(e, c, onAdd)}
                >
                  <CardImage
                    card={viewOf(c)}
                    displayWidth={104}
                    lazy
                    priority="low"
                    shaped
                    className="size-full"
                  />
                </div>
              )}
            />
          </div>
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ toggles */

/** the type filters' names, beside their icons (cardTypeIconPaths, as a choice of card type shows them) */
const TYPE_NAMES: Record<TypeKey, string> = {
  Land: 'Lands',
  Creature: 'Creatures',
  Artifact: 'Artifacts',
  Sorcery: 'Sorceries',
  Instant: 'Instants',
  Enchantment: 'Enchantments',
  Planeswalker: 'Planeswalkers',
};

function ToggleGroup<T extends string>({
  label,
  all,
  on,
  set,
  render,
  names,
}: {
  label: string;
  all: readonly T[];
  on: T[];
  set: (next: T[]) => void;
  render: (value: T) => ReactNode;
  names?: Partial<Record<T, string>>;
}) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-0.5 rounded-md bg-bg-0/50 p-0.5">
      {all.map((value) => {
        const active = on.includes(value);
        return (
          <Tooltip
            key={value}
            content={`${names?.[value] ?? value} · Alt-click: only this · Ctrl-click: all others`}
          >
            <button
              type="button"
              aria-pressed={active}
              aria-label={names?.[value] ?? value}
              onClick={(e) => {
                if (e.altKey) set([value]);
                else if (e.ctrlKey || e.metaKey) set(all.filter((v) => v !== value));
                else set(active ? on.filter((v) => v !== value) : [...on, value]);
              }}
              className={clsx(
                'flex h-7 min-w-7 items-center justify-center rounded-sm px-1.5 text-xs font-semibold transition-[opacity,background-color]',
                active ? 'bg-bg-3 text-fg' : 'text-fg-muted opacity-45 hover:opacity-80',
              )}
            >
              {render(value)}
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ list */

/** the result table, drawn only where it is scrolled to (the whole database is ~100,000 printings) */
function ResultList({
  count,
  rowsOf,
  selected,
  onSelect,
  onAdd,
  onHover,
  sort,
  onSort,
}: {
  count: number;
  /** the results from..to; a new function means new results */
  rowsOf: (from: number, to: number) => CatalogCard[];
  sort: SortKey[];
  onSort: (sort: SortKey[]) => void;
  selected: string | null;
  onSelect: (card: CatalogCard | null) => void;
  onAdd: (card: CatalogCard, zone: Zone) => void;
  onHover: (card: CatalogCard | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const { onScroll: keepScroll } = useKeptScroll('search:list', box);
  const [top, setTop] = useState(0);
  const [height, setHeight] = useState(400);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setHeight(el.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // a new search starts at the top (not the one it opens with: that comes back where it was left); the scroll event
  // this fires (if it moved) updates `top`
  const opened = useRef(rowsOf);
  useEffect(() => {
    if (box.current && rowsOf !== opened.current) box.current.scrollTop = 0;
  }, [rowsOf]);
  const first = Math.max(0, Math.floor(top / TABLE_ROW) - 5);
  const last = Math.min(count, Math.ceil((top + height) / TABLE_ROW) + 5);
  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 pb-3">
      <CardTableHeader className="shrink-0" sort={sort} onSort={onSort} />
      <div
        ref={box}
        className="min-h-0 flex-1 overflow-y-auto"
        onScroll={(e) => {
          setTop(e.currentTarget.scrollTop);
          keepScroll(e);
        }}
        onMouseLeave={() => onHover(null)}
        onClick={(e) => {
          if (!(e.target as Element).closest('[role=row]')) onSelect(null);
        }}
      >
        <div className="relative" style={{ height: count * TABLE_ROW }}>
          {rowsOf(first, last).map((c, i) => {
            const k = keyOf(c);
            return (
              <CardTableRow
                key={k}
                selected={selected === k}
                onMouseEnter={() => onHover(c)}
                onMouseLeave={() => onHover(null)}
                onClick={() => onSelect(c)}
                onDoubleClick={(e) => onAdd(c, e.altKey ? 'side' : 'main')}
                onPointerDown={(e) => dragOut(e, c, onAdd)}
                className="absolute inset-x-0 cursor-default"
                style={{ top: (first + i) * TABLE_ROW }}
              >
                <CardCells card={c} />
              </CardTableRow>
            );
          })}
        </div>
        {!count ? <p className="py-6 text-center text-sm text-fg-muted">No cards match.</p> : null}
      </div>
    </div>
  );
}

/** the opened boosters ignore rarity and Penny Dreadful, as the old limited mode did: say so on hover */
function NotForBoosters({ pool, children }: { pool: boolean; children: ReactElement }) {
  return pool ? <Tooltip content="Not used for opened boosters">{children}</Tooltip> : children;
}
