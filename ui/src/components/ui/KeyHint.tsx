import clsx from 'clsx';
import { CornerDownLeft } from 'lucide-react';
import { keyCap, keyCapPlain } from './classes';

const GOLD = 'border-[#9c7226]/60 bg-[#f4d48d]/60 text-[#5a3f0c]';
const GOLD_ON_HOVER =
  'group-hover:border-[#9c7226]/60 group-hover:border-b-[#9c7226]/60 group-hover:bg-[#f4d48d]/60 group-hover:text-[#5a3f0c]';

/**
 * A tiny keycap naming the shortcut for a button (on a gold button, `onGold`; on one that turns gold when hovered,
 * `'hover'`, with `group` on the button; on a gold-tinted one, a chosen option, `'tint'`); Enter is drawn as ↵.
 */
export function KeyHint({ keyName, onGold }: { keyName: string; onGold: boolean | 'hover' | 'tint' }) {
  return (
    <kbd
      aria-label={`Shortcut ${keyName}`}
      className={clsx(
        keyCap,
        onGold === true
          ? GOLD
          : onGold === 'tint'
            ? 'border-accent/45 bg-accent/15 text-accent'
            : clsx(keyCapPlain, 'transition-colors'),
        onGold === 'hover' && GOLD_ON_HOVER,
      )}
    >
      {keyName === 'Enter' ? <CornerDownLeft className="size-3" strokeWidth={2.5} /> : keyName}
    </kbd>
  );
}
