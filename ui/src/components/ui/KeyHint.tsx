import clsx from 'clsx';
import { CornerDownLeft } from 'lucide-react';

const GOLD = 'border-[#9c7226]/60 bg-[#f4d48d]/60 text-[#5a3f0c]';
const GOLD_ON_HOVER =
  'group-hover:border-[#9c7226]/60 group-hover:border-b-[#9c7226]/60 group-hover:bg-[#f4d48d]/60 group-hover:text-[#5a3f0c]';

/**
 * A tiny keycap naming the shortcut for a button (on a gold button, `onGold`; on one that turns gold when hovered,
 * `'hover'`, with `group` on the button); Enter is drawn as ↵.
 */
export function KeyHint({ keyName, onGold }: { keyName: string; onGold: boolean | 'hover' }) {
  return (
    <kbd
      aria-label={`Shortcut ${keyName}`}
      className={clsx(
        'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-[5px] border border-b-2 px-1 font-sans text-[10px] leading-none font-semibold tracking-wide',
        onGold === true
          ? GOLD
          : 'border-white/15 border-b-white/25 bg-white/[0.06] text-fg-2 transition-colors',
        onGold === 'hover' && GOLD_ON_HOVER,
      )}
    >
      {keyName === 'Enter' ? <CornerDownLeft className="size-3" strokeWidth={2.5} /> : keyName}
    </kbd>
  );
}
