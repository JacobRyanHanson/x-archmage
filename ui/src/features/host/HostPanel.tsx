/**
 * "Host a server": starts a server on this computer, has the router forward its ports and the firewall let them in,
 * then shows the addresses to give friends. Each step's live state comes from the bridge (HostService).
 */
import clsx from 'clsx';
import {
  Check,
  CircleCheck,
  CircleDashed,
  CircleMinus,
  CircleX,
  Copy,
  Globe,
  House,
  Lightbulb,
  RadioTower,
  Router,
  Server,
  Shield,
  TriangleAlert,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { HostStatus, HostStep, HostStepState } from '@/bridge/types';
import {
  Button,
  Dialog,
  ErrorLine,
  Field,
  Input,
  SectionTitle,
  Spinner,
  Tooltip,
} from '@/components/ui/primitives';
import {
  closeHostPanel,
  isHosting,
  playOnMyServer,
  portsProblem,
  startHosting,
  stopHosting,
  useHost,
} from './host-store';

export function HostPanel({
  username,
  onUseServer,
}: {
  /** the home screen's username, to connect to the server at once */
  username: string;
  /** "Play on my server" chose the server list's "My server" entry */
  onUseServer: (serverId: string) => void;
}) {
  const open = useHost((s) => s.panelOpen);
  const status = useHost((s) => s.status);
  const error = useHost((s) => s.error);
  const [playError, setPlayError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const phase = status?.phase ?? 'idle';
  const editable = phase === 'idle' || phase === 'failed';

  const play = async () => {
    setJoining(true);
    setPlayError(null);
    try {
      const result = await playOnMyServer(username);
      onUseServer(result.serverId);
      setPlayError(result.error);
      if (!username.trim()) closeHostPanel();
    } finally {
      setJoining(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? undefined : closeHostPanel())}
      title="Host a server"
      description={describe(status)}
      footer={<Footer status={status} joining={joining} onPlay={play} />}
    >
      <div className="flex flex-col gap-5">
        {editable ? <PortFields /> : null}
        {status && phase !== 'idle' ? <Steps status={status} /> : <WhatHappens />}
        {status && isHosting(status) ? <Addresses status={status} /> : null}
        {status?.advice ? <Advice text={status.advice} /> : null}
        {phase === 'failed' && status?.logFile ? (
          <p className="text-xs text-fg-muted">
            The server&apos;s log is in{' '}
            <span className="font-mono break-all text-fg-2">{status.logFile}</span>
          </p>
        ) : null}
        <ErrorLine error={error ?? playError} />
      </div>
    </Dialog>
  );
}

function describe(status: HostStatus | null): string {
  switch (status?.phase ?? 'idle') {
    case 'idle':
      return 'Run a server on this computer, so friends can join your games.';
    case 'running':
      return 'Your server is running. Give friends the address below.';
    default:
      return status?.message ?? '';
  }
}

/** before starting: what will happen to the computer and the router */
function WhatHappens() {
  return (
    <ul className="flex flex-col gap-3 text-sm text-fg-2">
      <Line icon={<Server className="size-4" />}>Archmage starts an XMage server on this computer.</Line>
      <Line icon={<Router className="size-4" />}>
        It asks your router to forward its ports to this computer (UPnP), so friends elsewhere can reach it.
      </Line>
      <Line icon={<Shield className="size-4" />}>
        It lets the ports through this computer&apos;s firewall. Your computer may ask you for permission.
      </Line>
    </ul>
  );
}

function Line({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="mt-0.5 text-fg-muted">{icon}</span>
      <span className="leading-relaxed">{children}</span>
    </li>
  );
}

function PortFields() {
  const port = useHost((s) => s.port);
  const secondaryPort = useHost((s) => s.secondaryPort);
  const problem = portsProblem(port, secondaryPort);
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Port" hint="Friends connect to this one">
          <Input
            type="number"
            value={port}
            onChange={(e) => useHost.setState({ port: Number(e.target.value) })}
          />
        </Field>
        <Field label="Second port" hint="The server's callback port">
          <Input
            type="number"
            value={secondaryPort}
            onChange={(e) => useHost.setState({ secondaryPort: Number(e.target.value) })}
          />
        </Field>
      </div>
      {problem ? <p className="text-xs text-danger">{problem}</p> : null}
    </div>
  );
}

const STEP_LABELS = { server: 'Server', router: 'Router', firewall: 'Firewall' } as const;
const STEP_ICONS = { server: Server, router: Router, firewall: Shield } as const;

function Steps({ status }: { status: HostStatus }) {
  return (
    <div className="flex flex-col gap-1.5">
      {(['server', 'router', 'firewall'] as const).map((key) => (
        <StepRow key={key} label={STEP_LABELS[key]} Icon={STEP_ICONS[key]} step={status[key]} />
      ))}
    </div>
  );
}

const STATE_TONE: Record<HostStepState, string> = {
  idle: 'text-fg-muted',
  working: 'text-fg-2',
  ok: 'text-success',
  warning: 'text-warning',
  error: 'text-danger',
  skipped: 'text-fg-muted',
};

function StateIcon({ state }: { state: HostStepState }) {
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

function StepRow({ label, Icon, step }: { label: string; Icon: typeof Server; step: HostStep }) {
  return (
    <div className="flex items-start gap-3 rounded-md bg-bg-1/70 px-3 py-2.5 shadow-[inset_0_0_0_1px_var(--color-line)]">
      <Icon className="mt-0.5 size-4 shrink-0 text-fg-muted" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-sm font-medium text-fg">{label}</span>
        <span className="text-[13px] leading-snug text-fg-2">{step.message}</span>
      </div>
      <span className="mt-0.5">
        <StateIcon state={step.state} />
      </span>
    </div>
  );
}

function Addresses({ status }: { status: HostStatus }) {
  const lan = status.lanAddresses[0];
  const internet = status.internetReady && status.externalAddress ? status.externalAddress : null;
  if (!lan && !internet) return null;
  return (
    <div className="flex flex-col gap-2">
      <SectionTitle>Give friends this address</SectionTitle>
      {internet ? (
        <AddressRow
          icon={<Globe className="size-4" />}
          label="Friends elsewhere"
          address={`${internet}:${status.port}`}
          ready={status.phase === 'running'}
        />
      ) : null}
      {lan ? (
        <AddressRow
          icon={<House className="size-4" />}
          label="Friends on your home network"
          address={`${lan}:${status.port}`}
          ready={status.phase === 'running'}
        />
      ) : null}
    </div>
  );
}

function AddressRow({
  icon,
  label,
  address,
  ready,
}: {
  icon: ReactNode;
  label: string;
  address: string;
  ready: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard.writeText(address).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    });
  return (
    <div className="flex items-center gap-3 rounded-md bg-bg-0/50 px-3 py-2 shadow-[inset_0_0_0_1px_var(--color-line-strong)]">
      <span className="text-fg-muted">{icon}</span>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="text-xs text-fg-muted">{label}</span>
        <span className={clsx('truncate font-mono text-[15px]', ready ? 'text-fg' : 'text-fg-muted')}>
          {address}
        </span>
      </div>
      <Tooltip content={copied ? 'Copied' : 'Copy address'}>
        <Button variant="ghost" size="icon-sm" aria-label={`Copy ${address}`} onClick={copy}>
          {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
        </Button>
      </Tooltip>
    </div>
  );
}

function Advice({ text }: { text: string }) {
  return (
    <div className="flex items-start gap-3 rounded-md bg-warning/10 px-3.5 py-3 text-sm text-fg-2 shadow-[inset_0_0_0_1px_rgb(242_153_74/0.3)]">
      <Lightbulb className="mt-0.5 size-4 shrink-0 text-warning" />
      <div className="flex flex-col gap-2 leading-relaxed">
        {text.split(/\n\s*\n/).map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </div>
    </div>
  );
}

function Footer({
  status,
  joining,
  onPlay,
}: {
  status: HostStatus | null;
  joining: boolean;
  onPlay: () => void;
}) {
  const port = useHost((s) => s.port);
  const secondaryPort = useHost((s) => s.secondaryPort);
  const phase = status?.phase ?? 'idle';
  switch (phase) {
    case 'idle':
    case 'failed':
      return (
        <>
          <Button onClick={closeHostPanel}>Close</Button>
          <Button
            variant="primary"
            disabled={!!portsProblem(port, secondaryPort)}
            disabledReason={portsProblem(port, secondaryPort)}
            onClick={() => void startHosting()}
          >
            <RadioTower className="size-4" /> {phase === 'failed' ? 'Try again' : 'Start hosting'}
          </Button>
        </>
      );
    case 'stopping':
      return (
        <Button loading disabled disabledReason="Stopping the server…">
          Stopping…
        </Button>
      );
    default:
      return (
        <>
          <Button variant="danger" onClick={() => void stopHosting()}>
            Stop hosting
          </Button>
          <Button
            variant="primary"
            disabled={phase !== 'running'}
            disabledReason="Wait for the server to finish starting"
            loading={joining}
            onClick={onPlay}
          >
            Play on my server
          </Button>
        </>
      );
  }
}

/** The home screen's entry: "Host a server", or while hosting, the server's state and port. */
export function HostEntry({ onOpen }: { onOpen: () => void }) {
  const status = useHost((s) => s.status);
  const hosting = isHosting(status);
  const running = status?.phase === 'running';
  return (
    <button
      type="button"
      onClick={onOpen}
      className={clsx(
        'flex h-9 cursor-pointer items-center gap-2 rounded-sm px-3 text-sm transition-colors',
        hosting
          ? 'text-fg-2 hover:bg-white/4 hover:text-fg'
          : 'text-fg-muted hover:bg-white/4 hover:text-fg-2',
      )}
    >
      {hosting ? (
        running ? (
          <span className="size-2 rounded-full bg-success shadow-[0_0_8px_rgb(76_195_138/0.6)]" />
        ) : (
          <Spinner className="size-3.5" />
        )
      ) : (
        <RadioTower className="size-4" />
      )}
      {hosting ? (running ? `Hosting on port ${status.port}` : 'Starting your server…') : 'Host a server'}
    </button>
  );
}

/** The lobby header's reminder while this computer hosts: the address to share, copied with a click. */
export function HostingChip() {
  const status = useHost((s) => s.status);
  const [copied, setCopied] = useState(false);
  if (!status || !isHosting(status)) return null;
  const host =
    status.internetReady && status.externalAddress ? status.externalAddress : status.lanAddresses[0];
  const address = host ? `${host}:${status.port}` : null;
  const running = status.phase === 'running';
  return (
    <Tooltip
      title={running ? 'You are hosting' : 'Your server is starting'}
      content={
        address
          ? `Friends join at ${address}. Click to copy it. Stop hosting from the home screen.`
          : 'Stop hosting from the home screen.'
      }
      side="bottom"
    >
      <button
        type="button"
        onClick={() => {
          if (!address) return;
          void navigator.clipboard.writeText(address).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          });
        }}
        className="flex h-6 cursor-pointer items-center gap-1.5 rounded-full bg-success/10 px-2.5 text-xs font-medium text-success shadow-[inset_0_0_0_1px_rgb(76_195_138/0.3)] transition-colors hover:bg-success/15"
      >
        {running ? <RadioTower className="size-3.5" /> : <Spinner className="size-3 text-success" />}
        {copied ? 'Copied' : 'Hosting'}
      </button>
    </Tooltip>
  );
}
