/**
 * The settings layout Preferences, New table and New tournament share: a list of pages on the left, the chosen one
 * on the right under its title, its settings in groups of rows (what it is and a word on it, its control on the
 * right).
 */
import clsx from 'clsx';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { SectionTitle, Switch } from './primitives';

export interface SettingsPage<T extends string> {
  id: T;
  label: string;
  icon: LucideIcon;
  /** a count beside the label (e.g. the custom options set) */
  badge?: number;
}

export function SettingsLayout<T extends string>({
  label,
  pages,
  current,
  onSelect,
  children,
}: {
  /** what the page list is, for screen readers */
  label: string;
  pages: SettingsPage<T>[];
  current: T;
  onSelect: (page: T) => void;
  children: ReactNode;
}) {
  const page = pages.find((p) => p.id === current) ?? pages[0]!;
  return (
    <div className="flex h-[min(34rem,64vh)] gap-6">
      <nav aria-label={label} className="flex w-48 shrink-0 flex-col gap-0.5 border-r border-line pr-4">
        {pages.map(({ id, label: name, icon: Icon, badge }) => (
          <button
            key={id}
            type="button"
            aria-current={id === current ? 'page' : undefined}
            onClick={() => onSelect(id)}
            className={clsx(
              'flex h-9 cursor-pointer items-center gap-2.5 rounded-sm px-2.5 text-left text-sm transition-colors',
              id === current ? 'bg-white/[0.06] text-fg' : 'text-fg-2 hover:bg-white/[0.03] hover:text-fg',
            )}
          >
            <Icon className={clsx('size-4 shrink-0', id === current ? 'text-accent' : 'text-fg-muted')} />
            <span className="min-w-0 flex-1 truncate">{name}</span>
            {badge ? (
              <span className="tabular rounded-full bg-accent/15 px-1.5 text-[11px] leading-4 font-semibold text-accent">
                {badge}
              </span>
            ) : null}
          </button>
        ))}
      </nav>
      <div className="min-w-0 flex-1 overflow-y-auto pr-1">
        <header className="mb-4">
          <h3 className="font-display text-lg font-semibold tracking-wide text-fg">{page.label}</h3>
        </header>
        {children}
      </div>
    </div>
  );
}

/** a card of rows, under an optional small title */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      {title ? (
        <SectionTitle as="h4" className="mb-1.5">
          {title}
        </SectionTitle>
      ) : null}
      <div className="divide-y divide-line rounded-lg bg-bg-1/60 shadow-[inset_0_0_0_1px_var(--color-line)]">
        {children}
      </div>
    </section>
  );
}

/** a setting: its name and a word on it, its control on the right. A switch's row is its label (clicking the text
 * toggles it); other controls' rows are not */
export function Row({
  label,
  hint,
  control,
  labelled = false,
}: {
  label: ReactNode;
  hint?: ReactNode;
  control: ReactNode;
  labelled?: boolean;
}) {
  const Tag = labelled ? 'label' : 'div';
  return (
    <Tag
      className={clsx(
        'flex min-h-14 items-center justify-between gap-6 px-4 py-2',
        labelled && 'cursor-pointer',
      )}
    >
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm text-fg">{label}</span>
        {hint ? <span className="text-xs leading-snug text-fg-muted">{hint}</span> : null}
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
}: {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <Row
      labelled
      label={label}
      hint={hint}
      control={
        <Switch
          checked={checked}
          onChange={onChange}
          disabled={disabled}
          ariaLabel={typeof label === 'string' ? label : undefined}
        />
      }
    />
  );
}
