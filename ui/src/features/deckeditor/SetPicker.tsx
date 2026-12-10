import * as RadixPopover from '@radix-ui/react-popover';
import clsx from 'clsx';
import { Check, ChevronDown } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { fuzzyFilter } from '@/lib/fuzzy';
import { ALL_SETS, type Format } from './formats';

/**
 * The set/format combobox, with the fast search: one entry, or (multi) several with Ctrl-click, which stand for the
 * union of their sets. From the keyboard: the arrows move through the matches, Enter chooses (Ctrl+Enter adds).
 */
export function SetPicker({
  formats,
  chosen,
  onChange,
  multi = true,
  className = 'w-60',
}: {
  formats: Format[] | null;
  chosen: string[];
  onChange: (names: string[]) => void;
  multi?: boolean;
  className?: string;
}) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const shown = fuzzyFilter(formats ?? [], query, (f) => f.name);
  // the highlighted match: the first one whenever the search changes
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const id = useId();
  useEffect(() => {
    list.current?.querySelector('[data-active]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const label =
    chosen.length > 1
      ? `Multiple sets selected: ${chosen.length}`
      : (chosen[0] ?? ALL_SETS).replace(/^- /, '');
  const toggle = (name: string, several: boolean) => {
    if (!multi || !several || name === ALL_SETS) {
      setOpen(false);
      return onChange([name]);
    }
    const base = chosen.filter((n) => n !== ALL_SETS);
    const next = base.includes(name) ? base.filter((n) => n !== name) : [...base, name];
    onChange(next.length ? next : [ALL_SETS]);
  };
  return (
    <RadixPopover.Root open={open} onOpenChange={setOpen}>
      <RadixPopover.Trigger asChild>
        <button
          type="button"
          className={clsx(
            'flex h-8 items-center justify-between gap-2 rounded-sm bg-bg-0/60 px-2.5 text-[13px] text-fg shadow-[inset_0_0_0_1px_var(--color-line)]',
            className,
          )}
        >
          <span className="truncate">{label}</span>
          <ChevronDown className="size-3.5 shrink-0 text-fg-muted" />
        </button>
      </RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          align="start"
          sideOffset={6}
          className="z-50 flex max-h-[60vh] w-80 animate-fade-in flex-col rounded-lg bg-bg-2 shadow-modal"
        >
          <div className="border-b border-line p-2">
            <input
              autoFocus
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  const step = e.key === 'ArrowDown' ? 1 : -1;
                  setActive((i) => Math.min(Math.max(i + step, 0), Math.max(shown.length - 1, 0)));
                } else if (e.key === 'Enter' && shown[active]) {
                  e.preventDefault();
                  toggle(shown[active].name, e.ctrlKey || e.metaKey);
                }
              }}
              role="combobox"
              aria-expanded
              aria-controls={`${id}-list`}
              aria-activedescendant={shown[active] ? `${id}-${active}` : undefined}
              placeholder="Find a set or format"
              className="h-8 w-full rounded-sm bg-bg-0/60 px-2.5 text-[13px] text-fg shadow-[inset_0_0_0_1px_var(--color-line)] outline-none"
            />
            {multi ? (
              <p className="mt-1.5 text-2xs text-fg-muted">
                Click to choose one; Ctrl-click to choose several.
              </p>
            ) : null}
          </div>
          <ul ref={list} id={`${id}-list`} role="listbox" className="min-h-0 flex-1 overflow-y-auto p-1">
            {!formats ? <li className="px-2 py-1.5 text-xs text-fg-muted">Loading…</li> : null}
            {shown.map((f, i) => (
              <li
                key={f.name}
                id={`${id}-${i}`}
                role="option"
                aria-selected={chosen.includes(f.name)}
                data-active={i === active ? '' : undefined}
              >
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => toggle(f.name, e.ctrlKey || e.metaKey)}
                  onMouseMove={() => setActive(i)}
                  className={clsx(
                    'flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-[13px]',
                    i === active && 'bg-white/6',
                    f.name.startsWith('-') || f.name.startsWith('*') ? 'font-semibold text-fg' : 'text-fg-2',
                  )}
                >
                  <Check
                    className={clsx(
                      'size-3.5 shrink-0',
                      chosen.includes(f.name) ? 'text-accent' : 'invisible',
                    )}
                  />
                  <span className="truncate">{f.name.replace(/^- /, '')}</span>
                </button>
              </li>
            ))}
          </ul>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}
