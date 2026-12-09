import type { ReactNode } from 'react';
import { cx } from '@/components/ui/primitives';
import { useAvatar } from './useAvatar';

/** a round avatar picture, or `fallback` (a flag, an icon) in the same place when the player has none */
export function PlayerAvatar({
  name,
  isMe,
  fallback,
  className,
}: {
  name: string;
  isMe: boolean;
  fallback: ReactNode;
  className?: string;
}) {
  const src = useAvatar(name, isMe);
  return src ? (
    <img
      src={src}
      alt=""
      draggable={false}
      className={cx('shrink-0 rounded-full bg-bg-3 object-cover', className)}
    />
  ) : (
    fallback
  );
}
