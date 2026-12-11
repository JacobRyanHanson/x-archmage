/**
 * The update screen: while the app updates itself to the latest release at start (bridge update.Updater), each step
 * and the download's progress; Not now keeps this version for this run. A failure says why, with the release page
 * for a manual download.
 */
import clsx from 'clsx';
import {
  CircleCheck,
  CircleDashed,
  Download,
  ExternalLink,
  PackageOpen,
  RotateCw,
  ShieldCheck,
} from 'lucide-react';
import { useShallow } from 'zustand/react/shallow';
import { Button, Dialog, Spinner } from '@/components/ui/primitives';
import type { UpdateStatus } from '@/bridge/types';
import { dismissUpdate, skipUpdate, updateShown, useUpdate } from './update-store';

type StepState = 'waiting' | 'working' | 'done';

const STEPS = [
  { key: 'download', label: 'Download', Icon: Download },
  { key: 'check', label: 'Check', Icon: ShieldCheck },
  { key: 'install', label: 'Install', Icon: PackageOpen },
  { key: 'restart', label: 'Restart', Icon: RotateCw },
] as const;

/** the step under way for each state (the download is checked as it ends) */
const STEP_AT: Partial<Record<UpdateStatus['state'], number>> = {
  DOWNLOADING: 0,
  INSTALLING: 2,
  RESTARTING: 3,
};

function stepStates(status: UpdateStatus): StepState[] {
  const at = STEP_AT[status.state] ?? -1;
  return STEPS.map((_, i) => (i < at ? 'done' : i === at ? 'working' : 'waiting'));
}

const megabytes = (bytes: number) => (bytes / 1_048_576).toFixed(1);

export function UpdateDialog() {
  const { status, shown } = useUpdate(useShallow((s) => ({ status: s.status, shown: updateShown(s) })));
  if (!status || !shown) return null;
  const failed = status.state === 'FAILED';
  const versions = (
    <span className="tabular-nums">
      {status.current ? `Version ${status.current}` : 'This version'} → {status.latest ?? 'the latest'}
    </span>
  );
  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : dismissUpdate())}
      dismissible={failed}
      width="sm"
      title={failed ? "Archmage couldn't update" : 'Updating Archmage'}
      description={versions}
      footer={<Footer status={status} />}
    >
      {failed ? (
        <p className="text-sm leading-relaxed text-fg-2">
          {status.message ?? 'Something went wrong.'} This version keeps working; Archmage tries again the
          next time it starts.
        </p>
      ) : (
        <Progress status={status} />
      )}
    </Dialog>
  );
}

function Progress({ status }: { status: UpdateStatus }) {
  const states = stepStates(status);
  const fraction = status.total > 0 ? Math.min(1, status.received / status.total) : 0;
  const downloading = status.state === 'DOWNLOADING';
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <div className="h-2 overflow-hidden rounded-full bg-bg-1 shadow-[inset_0_0_0_1px_var(--color-line)]">
          <div
            className={clsx(
              'h-full rounded-full bg-accent transition-[width] duration-200 ease-linear',
              !downloading && 'w-full',
            )}
            style={downloading ? { width: `${(fraction * 100).toFixed(1)}%` } : undefined}
          />
        </div>
        <div className="flex justify-between text-xs text-fg-muted tabular-nums">
          <span>
            {downloading
              ? status.total > 0
                ? `${megabytes(status.received)} of ${megabytes(status.total)} MB`
                : `${megabytes(status.received)} MB`
              : status.state === 'INSTALLING'
                ? 'Downloaded and checked'
                : 'Installed'}
          </span>
          {downloading && status.total > 0 ? <span>{Math.floor(fraction * 100)}%</span> : null}
        </div>
      </div>
      <ol className="flex flex-col gap-1">
        {STEPS.map(({ key, label, Icon }, i) => (
          <li
            key={key}
            className={clsx(
              'flex items-center gap-3 rounded-md px-3 py-2 text-sm',
              states[i] === 'working'
                ? 'bg-bg-1/70 text-fg shadow-[inset_0_0_0_1px_var(--color-line)]'
                : 'text-fg-2',
              states[i] === 'waiting' && 'text-fg-muted',
            )}
          >
            <Icon className="size-4 shrink-0 text-fg-muted" />
            <span className="flex-1">{label}</span>
            <StepIcon state={states[i]!} />
          </li>
        ))}
      </ol>
      {status.state === 'RESTARTING' ? (
        <p className="text-[13px] leading-snug text-fg-2">
          Archmage is closing and opening again. This page reloads by itself; if it hasn't within a minute,
          open Archmage again.
        </p>
      ) : null}
    </div>
  );
}

function StepIcon({ state }: { state: StepState }) {
  switch (state) {
    case 'working':
      return <Spinner className="size-4 shrink-0 text-accent" />;
    case 'done':
      return <CircleCheck className="size-4 shrink-0 text-success" aria-label="Done" />;
    default:
      return <CircleDashed className="size-4 shrink-0 text-fg-muted" aria-label="Not started" />;
  }
}

function Footer({ status }: { status: UpdateStatus }) {
  const notes = status.releaseUrl ? (
    <a
      href={status.releaseUrl}
      target="_blank"
      rel="noreferrer"
      className="mr-auto inline-flex items-center gap-1.5 text-[13px] text-fg-2 hover:text-fg hover:underline"
    >
      {status.state === 'FAILED' ? 'Download it yourself' : "What's new"}
      <ExternalLink className="size-3.5" />
    </a>
  ) : null;
  if (status.state === 'FAILED')
    return (
      <>
        {notes}
        <Button variant="primary" onClick={dismissUpdate}>
          Continue
        </Button>
      </>
    );
  return (
    <>
      {notes}
      <Button
        variant="ghost"
        onClick={() => void skipUpdate()}
        disabled={status.state !== 'DOWNLOADING'}
        disabledReason="The new version is already being installed."
      >
        Not now
      </Button>
    </>
  );
}
