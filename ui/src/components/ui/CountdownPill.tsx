import { Hourglass } from 'lucide-react';
import { minutesSeconds } from '@/lib/time';
import { cx } from './classes';
import { Tooltip } from './primitives';

/**
 * A server clock in the top bar: MM:SS, orange from `warnAt` seconds, red from 10. `idle` shows instead, muted, while
 * no clock runs ("Waiting", "No limit").
 */
export function CountdownPill({
  left,
  warnAt,
  idle,
  tooltip,
}: {
  left: number;
  warnAt: number;
  idle?: string | null;
  tooltip: string;
}) {
  return (
    <Tooltip content={tooltip}>
      <span
        className={cx(
          'tabular flex h-7 min-w-20 items-center justify-center gap-1.5 rounded-sm bg-bg-3 px-2 text-sm font-semibold',
          idle ? 'text-fg-muted' : left <= 10 ? 'text-danger' : left <= warnAt ? 'text-warning' : 'text-fg',
        )}
      >
        <Hourglass className="size-3.5" aria-hidden />
        {idle || minutesSeconds(left)}
      </span>
    </Tooltip>
  );
}
