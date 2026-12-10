/**
 * A group of cards' heading, the same wherever cards are sorted into groups (search results, deck, sideboard, draft
 * picks): the category and its count followed by a line across, the division between one group and the next.
 */
import clsx from 'clsx';
import { paneBg } from '@/components/ui/classes';
import { Tooltip } from '@/components/ui/primitives';
import { RichText } from './RichText';

/** px a section's heading takes, its space below included (h-6 pb-2.5) */
export const SECTION_HEADER = 34;

const Count = ({ n }: { n: number }) => (
  <span className="tabular shrink-0 rounded-full bg-white/8 px-1.5 text-[11px] leading-4 font-semibold text-fg-2">
    {n.toLocaleString()}
  </span>
);

/** the category, cut off with its whole text on hover (a long one: "Artifact, Creature") */
const Category = ({ text }: { text: string }) => (
  <Tooltip whenTruncated content={<RichText text={text} />}>
    <span className="min-w-0 truncate text-xs font-medium text-fg">
      <RichText text={text} />
    </span>
  </Tooltip>
);

/**
 * Pinned to the top of the scrolling area while its section scrolls by, the next section's heading pushing it out
 * (it sticks within its section). Its background hides the cards passing under it: the pane's (paneBg), opaque.
 * Below a pinned row above the cards (the deck editor's column headings), --pinned-top is that row's height.
 */
export function SectionHeader({ category, count }: { category: string; count: number }) {
  return (
    <div className={clsx('sticky top-[var(--pinned-top,0px)] z-10 pb-2.5', paneBg)}>
      {/* centred between two rules: ——— Artifact, Creature 1 ——— */}
      <div className="flex h-6 items-center gap-2">
        <span aria-hidden className="h-px min-w-4 flex-1 bg-line" />
        <Category text={category || 'Cards'} />
        <Count n={count} />
        <span aria-hidden className="h-px min-w-4 flex-1 bg-line" />
      </div>
    </div>
  );
}
