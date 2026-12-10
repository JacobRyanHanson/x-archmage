import { Search } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { Tooltip } from './primitives';

/** A quiet filter box with a magnifier (the game's Zones tab card filter, the card hints' search). */
export function SearchField({
  value,
  onChange,
  placeholder,
  label,
  inputRef,
  onDone,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** the input's accessible name */
  label: string;
  inputRef?: Ref<HTMLInputElement>;
  /** Escape, or leaving the box empty: the caller may put it away */
  onDone?: () => void;
}) {
  return (
    // no fill of its own: the side panel's dropdowns' outline, gold while typing
    <label className="flex h-9 items-center gap-2 rounded-lg px-2.5 shadow-[inset_0_0_0_1px_var(--color-line-strong)] transition-shadow focus-within:shadow-[inset_0_0_0_1px_rgb(226_179_86/0.6)]">
      <Search className="size-4 shrink-0 text-fg-muted" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        ref={inputRef}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && onDone) {
            e.stopPropagation();
            onDone();
          }
        }}
        onBlur={() => {
          if (!value.trim()) onDone?.();
        }}
        className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-muted"
      />
    </label>
  );
}

/** one end of the search row: a full-width part or a 36px square, sliding between the two */
const slide = (wide: boolean) =>
  ({
    flex: wide ? '1 1 0px' : '0 0 36px',
    transition: 'flex 220ms cubic-bezier(0.2, 0, 0, 1)',
  }) as const;

/**
 * A side panel tab's header row with a search button on its right (the Zones tab, the choice tab). Opening the
 * search slides the header left until only its icon shows, while the button widens into the search box; clicking
 * the icon, Escape, or leaving the box empty slides them back and clears the search. The header's own left padding
 * (10px) and 16px icon make its 36px square the same as the button's.
 */
export function SearchHeaderRow({
  header,
  iconLabel,
  query,
  onQuery,
  label,
}: {
  /** the row when not searching; its outlined box clips (overflow-hidden) so it can shrink to its icon */
  header: ReactNode;
  /** names the header, shrunk to its icon */
  iconLabel: string;
  query: string;
  onQuery: (query: string) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // once the box is no longer inert
  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true });
  }, [open]);
  const close = () => {
    setOpen(false);
    onQuery('');
  };
  return (
    // a little more room under it than between the cards below
    <div className="mb-1.5 flex items-center gap-1.5">
      <div className="relative min-w-0 overflow-hidden rounded-lg" style={slide(!open)}>
        <div inert={open}>{header}</div>
        {open ? (
          <Tooltip title={iconLabel} content="Click to close the search.">
            <button
              type="button"
              aria-label={iconLabel}
              onClick={close}
              className="absolute inset-0 rounded-lg transition-colors hover:bg-white/6"
            />
          </Tooltip>
        ) : null}
      </div>
      <div className="relative min-w-0 overflow-hidden rounded-lg" style={slide(open)}>
        <div inert={!open}>
          <SearchField
            value={query}
            onChange={onQuery}
            placeholder="Search by name, type or text"
            label={label}
            inputRef={input}
            onDone={close}
          />
        </div>
        {open ? null : (
          <Tooltip content="Search these cards">
            <button
              type="button"
              aria-label={label}
              onClick={() => setOpen(true)}
              className="absolute inset-0 rounded-lg transition-colors hover:bg-white/6"
            />
          </Tooltip>
        )}
      </div>
    </div>
  );
}
