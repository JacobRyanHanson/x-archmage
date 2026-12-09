/** Class strings shared where a component doesn't fit (a grid header row, a button, a `<dt>`). */

/** a small all-caps section label, as SectionTitle draws it */
export const sectionLabel = 'text-2xs font-semibold tracking-[0.08em] text-fg-muted uppercase';

/** a data table: fixed columns, rows ruled by their cells' bottom borders (with Th) */
export const tableClass = 'w-full table-fixed border-separate border-spacing-0 text-[13px] text-fg-2';

/** a dropdown in the deck editor's toolbars (the sorts): the set picker's size, outline and chevron */
export const toolbarSelect =
  'h-8 w-32 px-2.5 text-[13px] shadow-[inset_0_0_0_1px_var(--color-line)] focus:shadow-[inset_0_0_0_1px_var(--color-accent)] [&_svg]:size-3.5';
