/** Class strings shared where a component doesn't fit (a grid header row, a button, a `<dt>`). */
import clsx, { type ClassValue } from 'clsx';
import type { ReactNode } from 'react';
import { extendTailwindMerge } from 'tailwind-merge';

/** clsx + conflict resolution, so a caller's `rounded-full` or `h-10` beats a component's default. */
const twMerge = extendTailwindMerge({ extend: { theme: { text: ['2xs'] } } });
export function cx(...classes: ClassValue[]): string {
  return twMerge(clsx(classes));
}

/** something that shows more on hover (a rules term, a card's name): dotted underline, gold while hovered */
export const hoverUnderline =
  'underline decoration-fg-muted/70 decoration-dotted underline-offset-[3px] hover:decoration-accent';

/** a small all-caps section label, as SectionTitle draws it */
export const sectionLabel = 'text-2xs font-semibold tracking-[0.08em] text-fg-muted uppercase';

/** a data table: fixed columns, rows ruled by their cells' bottom borders (with Th) */
export const tableClass = 'w-full table-fixed border-separate border-spacing-0 text-[13px] text-fg-2';

/** a dropdown in the deck editor's toolbars (the sorts): the set picker's size, outline and chevron */
export const toolbarSelect =
  'h-8 w-32 px-2.5 text-[13px] shadow-[inset_0_0_0_1px_var(--color-line)] focus:shadow-[inset_0_0_0_1px_var(--color-accent)] [&_svg]:size-3.5';

/** a keycap naming a shortcut (KeyHint on buttons, Kbd in menus and dialogs): its shape, and its look off gold */
export const keyCap =
  'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-[5px] border border-b-2 px-1 font-sans text-[10px] leading-none font-semibold tracking-wide';
export const keyCapPlain = 'border-white/15 border-b-white/25 bg-white/[0.06] text-fg-2';

/**
 * A pinned header's background, opaque so the rows passing under it are hidden: the pane's own (`--pane-bg`) under
 * any tint the pane has on top (`--pane-tint`, e.g. a deck lit up as you drag a card over it), so it reads as the pane.
 */
export const paneBg =
  'bg-[var(--pane-bg,var(--color-bg-0))] bg-[image:linear-gradient(var(--pane-tint,transparent),var(--pane-tint,transparent))]';

/** a reason worth showing: not empty (`cond && 'why'` gives false when there is none) */
export const hasReason = (reason: ReactNode): boolean =>
  reason != null && reason !== false && reason !== true && reason !== '';

/**
 * A disabled control's classes for while it stays hoverable (so it can say why it is disabled): its `disabled:` styles
 * always on, its hover, press and enabled-only ones off, so it looks just as it does natively disabled.
 */
export function disabledLook(classes: string | undefined): string {
  const own: string[] = [];
  const whenDisabled: string[] = [];
  for (const c of (classes ?? '').split(/\s+/)) {
    if (!c || /^(hover|active|enabled):/.test(c)) continue;
    if (!c.startsWith('disabled:')) own.push(c);
    else {
      const bare = c.slice('disabled:'.length);
      // natively disabled it may take no pointer: here it must, for the hover
      if (bare !== 'pointer-events-none' && !/^(hover|active):/.test(bare)) whenDisabled.push(bare);
    }
  }
  // its disabled styles over its own, as they were (a disabled cursor-wait over the default one)
  return cx(own, 'cursor-default', whenDisabled);
}
