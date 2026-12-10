/**
 * The pieces Preferences, New table and New tournament are built from: flat rows of settings (what it is and a word
 * on it, its control on the right, a hairline between), sections under a small heading, folds that say what they
 * hold while closed, tiles to pick one of, − / + number boxes, and dropdowns with their label above.
 *
 * Rows can be searched (SettingsSearch): a row that doesn't match its search hides, and the match is marked.
 */
import clsx from 'clsx';
import { ChevronDown, Minus, Plus } from 'lucide-react';
import { useContext, useState, type ReactNode } from 'react';
import { Select, Switch, WhyDisabled, type SelectOption } from './primitives';
import { SearchQuery, useSearchMatch } from './settingsSearch';

/* ------------------------------------------------------------------ search */

/** rows inside only show when they match `query` (their label and hint) */
export function SettingsSearch({ query, children }: { query: string; children: ReactNode }) {
  return <SearchQuery.Provider value={query.trim().toLowerCase()}>{children}</SearchQuery.Provider>;
}

/** text with the search's matches marked */
function Marked({ text }: { text: string }) {
  const query = useContext(SearchQuery);
  const at = query ? text.toLowerCase().indexOf(query) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark className="rounded-[3px] bg-accent/25 px-px text-fg">{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
}

/* ------------------------------------------------------------------ rows */

/** rows under an optional small heading; hidden when a search leaves none of its rows */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mb-2 not-has-[[data-row]]:hidden">
      {title ? (
        <h4 className="mt-4 mb-0.5 text-[11.5px] font-semibold tracking-[0.12em] text-fg-muted uppercase">
          {title}
        </h4>
      ) : null}
      <div className="divide-y divide-line">{children}</div>
    </section>
  );
}

/**
 * A setting: its name and a word on it, its control on the right. A switch's row is its label (clicking the text
 * toggles it); other controls' rows are not. `changed`: a gold dot, as the setting differs from its default.
 */
export function Row({
  label,
  hint,
  control,
  labelled = false,
  changed = false,
  search,
}: {
  label: ReactNode;
  hint?: ReactNode;
  control: ReactNode;
  labelled?: boolean;
  changed?: boolean;
  /** the text a search looks in, where the label or hint isn't plain text */
  search?: string;
}) {
  const matches = useSearchMatch();
  const text = search ?? [label, hint].filter((t) => typeof t === 'string').join(' ');
  if (!matches(text)) return null;
  const Tag = labelled ? 'label' : 'div';
  return (
    <Tag
      data-row=""
      className={clsx(
        'flex min-h-14 items-center justify-between gap-6 py-2.5',
        labelled && 'cursor-pointer',
      )}
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-2 text-sm font-medium text-fg">
          <span>{typeof label === 'string' ? <Marked text={label} /> : label}</span>
          {changed ? (
            <span
              aria-label="changed from the default"
              className="size-1.5 shrink-0 rounded-full bg-accent"
            />
          ) : null}
        </span>
        {hint ? (
          <span className="text-[12.5px] leading-snug text-fg-muted">
            {typeof hint === 'string' ? <Marked text={hint} /> : hint}
          </span>
        ) : null}
      </span>
      <span className="flex shrink-0 items-center gap-2">{control}</span>
    </Tag>
  );
}

export function SwitchRow({
  label,
  hint,
  checked,
  onChange,
  disabled,
  disabledReason,
  changed,
}: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
  /** while `disabled`: why, shown on the switch's hover */
  disabledReason?: ReactNode;
  changed?: boolean;
}) {
  return (
    <Row
      labelled
      label={label}
      hint={hint}
      changed={changed}
      control={
        <Switch
          checked={checked}
          onChange={onChange}
          disabled={disabled}
          disabledReason={disabledReason}
          ariaLabel={label}
        />
      }
    />
  );
}

/* ------------------------------------------------------------------ sections */

/** a part of a form, under a small heading: a note beside it, anything else (a count, a stepper) at its end */
export function FormSection({
  title,
  note,
  aside,
  children,
}: {
  title: string;
  note?: ReactNode;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="border-t border-line py-5 first:border-t-0 first:pt-4">
      <header className="mb-3 flex min-h-8 items-center gap-2.5">
        <h3 className="text-[13px] font-semibold tracking-[0.1em] text-fg-2 uppercase">{title}</h3>
        {note ? <span className="text-[12.5px] text-fg-muted">{note}</span> : null}
        {aside ? <span className="ml-auto flex items-center">{aside}</span> : null}
      </header>
      {children}
    </section>
  );
}

/**
 * A section folded away, saying what it holds while closed: its values in a line, those changed from their default
 * in gold.
 */
export function Fold({
  title,
  summary,
  children,
  defaultOpen = false,
}: {
  title: string;
  summary: { text: string; changed?: boolean }[];
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="mt-3 rounded-lg shadow-[inset_0_0_0_1px_var(--color-line)] first:mt-0">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-4 py-3 text-left hover:bg-white/[0.02]"
      >
        <span className="shrink-0 text-sm font-medium text-fg">{title}</span>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-fg-muted">
          {summary.map((part, i) => (
            <span key={i}>
              {i ? ' · ' : ''}
              <span className={part.changed ? 'text-accent' : undefined}>{part.text}</span>
            </span>
          ))}
        </span>
        <ChevronDown
          aria-hidden
          className={clsx('size-4 shrink-0 text-fg-muted transition-transform', open && 'rotate-180')}
        />
      </button>
      {open ? <div className="border-t border-line px-4 pb-1">{children}</div> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ tiles */

export function TileGrid({ label, cols, children }: { label: string; cols: number; children: ReactNode }) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="grid gap-2.5"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
    >
      {children}
    </div>
  );
}

/** one choice of several, shown as a card: its icon and name, a word on it below */
export function Tile({
  selected,
  icon,
  label,
  note,
  onSelect,
  disabled,
  disabledReason,
}: {
  selected: boolean;
  icon: ReactNode;
  label: ReactNode;
  note?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  /** while `disabled`: why, shown on hover and focus */
  disabledReason?: ReactNode;
}) {
  return (
    <WhyDisabled reason={disabledReason}>
      <button
        type="button"
        role="radio"
        aria-checked={selected}
        disabled={disabled}
        onClick={onSelect}
        className={clsx(
          'flex min-h-[4.6rem] cursor-pointer flex-col gap-1 rounded-[11px] px-3 py-2.5 text-left transition-colors disabled:cursor-default disabled:opacity-40',
          selected
            ? 'bg-accent/[0.08] shadow-[inset_0_0_0_1.5px_var(--color-accent)]'
            : 'bg-bg-1 shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-bg-3 hover:shadow-[inset_0_0_0_1px_var(--color-line-strong)]',
        )}
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-fg">
          <span
            className={clsx(
              'grid size-[22px] shrink-0 place-items-center rounded-md [&>svg]:size-3.5',
              selected ? 'bg-accent text-on-accent' : 'bg-bg-4 text-fg-2',
            )}
          >
            {icon}
          </span>
          <span className="min-w-0 truncate">{label}</span>
        </span>
        {note ? <span className="line-clamp-2 text-xs leading-snug text-fg-muted">{note}</span> : null}
      </button>
    </WhyDisabled>
  );
}

/* ------------------------------------------------------------------ numbers and choices */

/**
 * A number with − and + either side, kept inside [min, max]; the number itself can be typed over. `format` shows it
 * (as "100%"); `changed` shows it in gold.
 */
export function Stepper({
  value,
  min,
  max,
  step = 1,
  onChange,
  ariaLabel,
  format,
  changed = false,
  disabled = false,
  disabledReason,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  format?: (value: number) => string;
  changed?: boolean;
  disabled?: boolean;
  /** while `disabled`: why, shown on its hover */
  disabledReason?: ReactNode;
}) {
  const [typing, setTyping] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(max, Math.max(min, n));
  const commit = () => {
    if (typing === null) return;
    const n = Number(typing.replace(/[^\d.-]/g, ''));
    if (typing.trim() && Number.isFinite(n) && clamp(Math.round(n)) !== value) onChange(clamp(Math.round(n)));
    setTyping(null);
  };
  const button =
    'grid h-full w-8 cursor-pointer place-items-center text-fg-2 transition-colors hover:text-fg disabled:cursor-default disabled:opacity-30';
  const shown = (n: number) => (format ? format(n) : String(n));
  // the whole stepper off says its reason; else an end reached says so
  const why = (end: 'below' | 'above', n: number) =>
    disabled ? disabledReason : `Can't go ${end} ${shown(n)}`;
  return (
    <span
      role="group"
      aria-label={ariaLabel}
      className={clsx(
        'inline-flex h-[34px] shrink-0 items-center rounded-[9px] bg-bg-0/60 shadow-[inset_0_0_0_1px_var(--color-line)]',
        disabled && 'opacity-50',
      )}
    >
      <WhyDisabled reason={why('below', min)}>
        <button
          type="button"
          aria-label={`Less ${ariaLabel.toLowerCase()}`}
          disabled={disabled || value <= min}
          onClick={() => onChange(clamp(value - step))}
          className={button}
        >
          <Minus className="size-3.5" />
        </button>
      </WhyDisabled>
      <WhyDisabled reason={disabledReason}>
        <input
          aria-label={ariaLabel}
          inputMode="numeric"
          disabled={disabled}
          value={typing ?? (format ? format(value) : String(value))}
          onFocus={(e) => {
            setTyping(String(value));
            e.currentTarget.select();
          }}
          onChange={(e) => setTyping(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              setTyping(null);
              onChange(clamp(value + (e.key === 'ArrowUp' ? step : -step)));
            }
          }}
          className={clsx(
            'tabular [field-sizing:content] w-12 min-w-8 bg-transparent text-center text-sm font-semibold outline-none',
            changed ? 'text-accent' : 'text-fg',
          )}
        />
      </WhyDisabled>
      <WhyDisabled reason={why('above', max)}>
        <button
          type="button"
          aria-label={`More ${ariaLabel.toLowerCase()}`}
          disabled={disabled || value >= max}
          onClick={() => onChange(clamp(value + step))}
          className={button}
        >
          <Plus className="size-3.5" />
        </button>
      </WhyDisabled>
    </span>
  );
}

/** a dropdown with its label above it, filling its place in a row of them */
export function LabeledSelect<T extends string>({
  label,
  value,
  onChange,
  options,
  changed = false,
  disabled,
  disabledReason,
  placeholder,
}: {
  label: string;
  value: T | undefined;
  onChange: (value: T) => void;
  options: SelectOption<T>[];
  changed?: boolean;
  disabled?: boolean;
  /** while `disabled`: why, shown on its hover */
  disabledReason?: ReactNode;
  placeholder?: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="flex items-center gap-1.5 text-[12.5px] font-medium text-fg-2">
        {label}
        {changed ? (
          <span className="size-1.5 rounded-full bg-accent" aria-label="changed from the default" />
        ) : null}
      </span>
      <Select
        value={value}
        onChange={onChange}
        options={options}
        ariaLabel={label}
        disabled={disabled}
        disabledReason={disabledReason}
        placeholder={placeholder}
        className="w-full"
      />
    </div>
  );
}

/** choices side by side, each a column of the same width */
export function FieldRow({ cols = 3, children }: { cols?: number; children: ReactNode }) {
  return (
    <div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {children}
    </div>
  );
}
