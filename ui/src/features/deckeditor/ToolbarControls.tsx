/** The deck editor's small toolbar controls, the same for the search results, the deck and the sideboard (and the draft's sort direction) */
import clsx from 'clsx';
import { ArrowDownWideNarrow, ArrowUpNarrowWide, Check, LayoutGrid, List } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from '@/components/ui/classes';
import { Segmented, Tooltip, WhyDisabled } from '@/components/ui/primitives';

/** list or cards, as icons */
export function ViewToggle<T extends string>({
  value,
  onChange,
  list,
  cards,
}: {
  value: T;
  onChange: (value: T) => void;
  /** the values the list and the cards views are stored as */
  list: T;
  cards: T;
}) {
  return (
    <Segmented<T>
      size="sm"
      value={value}
      onChange={onChange}
      options={[
        {
          value: list,
          label: (
            <Tooltip content="List">
              <List className="size-3.5" aria-label="List" />
            </Tooltip>
          ),
        },
        {
          value: cards,
          label: (
            <Tooltip content="Cards">
              <LayoutGrid className="size-3.5" aria-label="Cards" />
            </Tooltip>
          ),
        },
      ]}
    />
  );
}

/** after a sort: ascending or descending, flipped by a click */
export function SortDirection({
  descending,
  onChange,
  disabled,
  disabledReason,
  className,
}: {
  descending: boolean;
  onChange: (descending: boolean) => void;
  disabled?: boolean;
  /** while `disabled`: why, shown on hover in place of its direction */
  disabledReason?: ReactNode;
  /** its size, to match a taller select */
  className?: string;
}) {
  const Icon = descending ? ArrowDownWideNarrow : ArrowUpNarrowWide;
  return (
    <Tooltip content={descending ? 'Descending' : 'Ascending'}>
      <WhyDisabled reason={disabledReason}>
        <button
          type="button"
          aria-label={descending ? 'Descending' : 'Ascending'}
          aria-pressed={descending}
          disabled={disabled}
          onClick={() => onChange(!descending)}
          className={cx(
            'flex size-8 shrink-0 items-center justify-center rounded-sm bg-bg-0/60 text-fg-2 shadow-[inset_0_0_0_1px_var(--color-line)] transition-colors hover:text-fg focus-visible:shadow-[inset_0_0_0_1px_var(--color-accent)] focus-visible:outline-none disabled:opacity-50 disabled:hover:text-fg-2',
            className,
          )}
        >
          <Icon className="size-4" />
        </button>
      </WhyDisabled>
    </Tooltip>
  );
}

/** an on/off option, ticked when on (Names, Piles…) */
export function ToggleChip({
  on,
  onClick,
  children,
  hidden = false,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
  /** kept in its place but not shown (nor reachable), so the controls around it don't move */
  hidden?: boolean;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      aria-hidden={hidden || undefined}
      tabIndex={hidden ? -1 : undefined}
      className={clsx(
        hidden && 'invisible',
        'flex h-7 items-center gap-1 rounded-full px-2.5 text-xs font-medium shadow-[inset_0_0_0_1px_var(--color-line)] transition-colors',
        on
          ? 'bg-accent/12 text-accent shadow-[inset_0_0_0_1px_var(--color-accent)]'
          : 'text-fg-muted hover:text-fg',
      )}
    >
      {on ? <Check className="size-3" /> : null}
      {children}
    </button>
  );
}
