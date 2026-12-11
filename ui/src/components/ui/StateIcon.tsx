/** A step's state as an icon: not started, under way (a spinner), done, needs attention, failed or skipped. */
import clsx from 'clsx';
import { CircleCheck, CircleDashed, CircleMinus, CircleX, TriangleAlert } from 'lucide-react';
import type { HostStepState } from '@/bridge/types';
import { Spinner } from './primitives';

const STATE_TONE: Record<HostStepState, string> = {
  idle: 'text-fg-muted',
  working: 'text-fg-2',
  ok: 'text-success',
  warning: 'text-warning',
  error: 'text-danger',
  skipped: 'text-fg-muted',
};

export function StateIcon({ state }: { state: HostStepState }) {
  const className = clsx('size-4 shrink-0', STATE_TONE[state]);
  switch (state) {
    case 'working':
      return <Spinner className="size-4 shrink-0 text-accent" />;
    case 'ok':
      return <CircleCheck className={className} aria-label="Done" />;
    case 'warning':
      return <TriangleAlert className={className} aria-label="Needs attention" />;
    case 'error':
      return <CircleX className={className} aria-label="Failed" />;
    case 'skipped':
      return <CircleMinus className={className} aria-label="Skipped" />;
    default:
      return <CircleDashed className={className} aria-label="Not started" />;
  }
}
