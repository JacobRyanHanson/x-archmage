/**
 * The cards as a table, the list view of the search results, the deck and the sideboard alike: name, cost, colour,
 * type, power/toughness, rarity, set, number and colour identity, after a count of copies in a deck.
 */
import clsx from 'clsx';
import type { HTMLAttributes } from 'react';
import { colorIdentity, rarityName, type SortableCard } from '@/components/mtg/cardSort';
import { ManaCost } from '@/components/mtg/RichText';
import { SectionTitle, Tooltip } from '@/components/ui/primitives';
import type { CatalogCard } from '@/state/catalog';

/** a row's height */
export const TABLE_ROW = 30;

/** a card the catalog doesn't know has only the sortable fields */
export type TableCard = SortableCard & Partial<Pick<CatalogCard, 'set' | 'number' | 'power' | 'toughness'>>;

/** the columns, with a count of copies first (a deck) or not (the search) */
const tableColumns = (counted: boolean) =>
  clsx(
    'grid gap-x-3',
    counted
      ? 'grid-cols-[2rem_minmax(0,2.4fr)_7rem_3.5rem_minmax(0,2fr)_4rem_5rem_4rem_4rem_4rem]'
      : 'grid-cols-[minmax(0,2.4fr)_7rem_3.5rem_minmax(0,2fr)_4rem_5rem_4rem_4rem_4rem]',
  );

export function CardTableHeader({ counted = false, className }: { counted?: boolean; className?: string }) {
  return (
    <SectionTitle
      as="div"
      className={clsx(tableColumns(counted), 'border-b border-line px-2 py-1.5', className)}
    >
      {counted ? <span className="text-right">#</span> : null}
      <span>Name</span>
      <span>Cost</span>
      <span>Color</span>
      <span>Type</span>
      <span>Stats</span>
      <span>Rarity</span>
      <span>Set</span>
      <span>No.</span>
      <span>Identity</span>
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
