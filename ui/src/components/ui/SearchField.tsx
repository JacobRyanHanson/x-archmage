import { Search } from 'lucide-react';

/** A quiet filter box with a magnifier (the game's Zones tab card filter, the card hints' search). */
export function SearchField({
  value,
  onChange,
  placeholder,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  /** the input's accessible name */
  label: string;
}) {
  return (
    <label className="flex h-8 items-center gap-1.5 rounded-lg bg-black/25 px-2.5 shadow-[inset_0_0_0_1px_var(--color-line)] focus-within:shadow-[inset_0_0_0_1px_var(--color-line-strong)]">
      <Search className="size-3.5 shrink-0 text-fg-muted" />
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="min-w-0 flex-1 bg-transparent text-[12px] text-fg outline-none placeholder:text-fg-muted"
      />
    </label>
  );
}
