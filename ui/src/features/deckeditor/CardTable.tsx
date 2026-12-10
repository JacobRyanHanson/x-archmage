/**
 * The cards as a table, the list view of the search results, the deck and the sideboard alike: name, cost, colour,
 * type, power/toughness, rarity, set, number and colour identity, after a count of copies in a deck.
 */
import clsx from 'clsx';
import type { HTMLAttributes } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import {
  clickSort,
  colorIdentity,
  rarityName,
  type SortableCard,
  type SortBy,
  type SortKey,
} from '@/components/mtg/cardSort';
import { ManaCost } from '@/components/mtg/RichText';
import { SectionTitle, Tooltip } from '@/components/ui/primitives';

/** a row's height */
export const TABLE_ROW = 30;
/** the headings' height (h-7) */
export const TABLE_HEADER = 28;

/** a card the catalog doesn't know has only the sortable fields */
export type TableCard = SortableCard;

/** the columns, with a count of copies first (a deck) or not (the search); room for a header's sort badge */
const tableColumns = (counted: boolean) =>
  clsx(
    'grid gap-x-3',
    counted
      ? 'grid-cols-[2.75rem_minmax(0,2.4fr)_7rem_4.5rem_minmax(0,2fr)_4.5rem_5.25rem_4rem_4rem_5.25rem]'
      : 'grid-cols-[minmax(0,2.4fr)_7rem_4.5rem_minmax(0,2fr)_4.5rem_5.25rem_4rem_4rem_5.25rem]',
  );

/** the columns and the sort each sorts by */
const COLUMNS: [label: string, by: SortBy][] = [
  ['Name', 'Name'],
  ['Cost', 'Casting Cost'],
  ['Color', 'Color'],
  ['Type', 'Card Type'],
  ['Stats', 'Stats'],
  ['Rarity', 'Rarity'],
  ['Set', 'Set'],
  ['No.', 'Number'],
  ['Identity', 'Color Identity'],
];

/** the deck's columns: its count of copies first */
const columnsOf = (counted: boolean) => (counted ? ([['#', 'Copies'], ...COLUMNS] as const) : COLUMNS);

/** sorting the cards: by the column's sort as {@link clickSort} says, from the headings over the list or the cards */
interface Sorting {
  sort: readonly SortKey[];
  onSort: (sort: SortKey[]) => void;
}

/** A column's heading as a sort button: its label, then (when it is a key) its place and direction. */
function SortButton({
  label,
  by,
  sort,
  onSort,
  className,
}: Sorting & { label: string; by: SortBy; className?: string }) {
  const at = sort.findIndex((k) => k.by === by);
  const key = sort[at];
  const Arrow = key?.descending ? ArrowDown : ArrowUp;
  return (
    <button
      type="button"
      aria-sort={at === 0 ? (key?.descending ? 'descending' : 'ascending') : undefined}
      className={clsx(
        'flex min-w-0 cursor-pointer items-center gap-1 text-left uppercase transition-colors hover:text-fg',
        key && 'text-fg',
        className,
      )}
      // a click doesn't take the focus: Shift/Ctrl held would show the keyboard's focus outline (and Shift-click
      // select text); the keyboard still reaches it (Tab, then Enter)
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => onSort(clickSort(sort, by, e))}
    >
      <span className="truncate">{label}</span>
      {key ? (
        <span
          className={clsx(
            // one size whether it shows its place or not, so nothing moves as keys come and go. Odd sizes: the
            // number and arrow (11 × 7 px) get the same room on each side, to the pixel. No gap: the arrow's own
            // margin is the space after the number; equal-width digits and pl-px put the ink in the middle
            'flex h-[15px] w-[23px] shrink-0 items-center justify-center rounded bg-accent pl-px text-[9px] leading-none tracking-normal text-bg-0 tabular-nums',
          )}
        >
          {sort.length > 1 ? at + 1 : null}
          <Arrow className="size-2.5" strokeWidth={3} />
        </span>
      ) : null}
    </button>
  );
}

/**
 * The column headings, over the list and over the cards alike (in the same place: switching views moves nothing).
 * With a sort, they are sort buttons (clickSort: click sorts by the column, Shift-click adds it
 * as the next key, Ctrl-click takes it out); each key shows its place and direction.
 */
export function CardTableHeader({
  counted = false,
  className,
  sort,
  onSort,
}: {
  counted?: boolean;
  className?: string;
} & Partial<Sorting>) {
  return (
    <SectionTitle
      as="div"
      // one height (TABLE_HEADER), so the cards view's pinned headings sit right under it
      className={clsx(tableColumns(counted), 'h-7 items-center border-b border-line px-2', className)}
    >
      {columnsOf(counted).map(([label, by]) =>
        sort && onSort ? (
          <SortButton
            key={label}
            label={label}
            by={by}
            sort={sort}
            onSort={onSort}
            className={clsx(label === '#' && 'justify-end')}
          />
        ) : (
          <span key={label} className={clsx(label === '#' && 'text-right')}>
            {label}
          </span>
        ),
      )}
    </SectionTitle>
  );
}

/** a row's cells: put in an element with `tableColumns` */
export function CardCells({ card, count }: { card: TableCard; count?: number }) {
  // the old table's stats column: power/toughness for creatures, "-" otherwise
  const stats = card.types.includes('Creature') ? `${card.power ?? ''}/${card.toughness ?? ''}` : '-';
  return (
    <>
      {count !== undefined ? (
        <span className="tabular truncate text-right text-xs text-fg-muted">{count}×</span>
      ) : null}
      <Tooltip whenTruncated content={card.name || 'Unknown card'}>
        <span className="truncate text-fg">{card.name || 'Unknown card'}</span>
      </Tooltip>
      <span className="truncate">{card.manaCost ? <ManaCost cost={card.manaCost} size="sm" /> : null}</span>
      <span className="truncate">{card.colors}</span>
      <span className="truncate">
        {[...card.supertypes, ...card.types].join(' ')}
        {card.subtypes?.length ? ` — ${card.subtypes.join(' ')}` : ''}
      </span>
      <span className="tabular truncate">{stats}</span>
      <span className="truncate">{rarityName(card.rarity)}</span>
      <span className="truncate text-fg-muted">{card.set ?? ''}</span>
      <span className="tabular truncate text-fg-muted">{card.number ?? ''}</span>
      <span className="truncate">{colorIdentity(card)}</span>
    </>
  );
}

/** a row of the table, the selected one marked */
export function CardTableRow({
  counted = false,
  selected,
  className,
  style,
  ...props
}: HTMLAttributes<HTMLDivElement> & { counted?: boolean; selected: boolean }) {
  return (
    <div
      role="row"
      aria-selected={selected}
      {...props}
      className={clsx(
        tableColumns(counted),
        'items-center px-2 text-[13px] text-fg-2',
        selected ? 'bg-accent/12 text-fg' : 'hover:bg-white/[0.04]',
        className,
      )}
      style={{ height: TABLE_ROW, ...style }}
    />
  );
}
