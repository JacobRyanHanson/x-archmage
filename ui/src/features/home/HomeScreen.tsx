import clsx from 'clsx';
import { KeyRound, Layers, Plus, Power, Server, SlidersHorizontal, Trash2, UserRound } from 'lucide-react';
import { motion } from 'motion/react';
import { useEffect, useState, type FormEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { cards } from '@/bridge/client';
import { imageUrl } from '@/components/mtg/CardImage';
import { Button, ConfirmDialog, Dialog, Field, Input, Spinner } from '@/components/ui/primitives';
import { openPreferences } from '@/features/settings/preferences-store';
import { openFreeEditor } from '@/features/deckeditor/editor-store';
import { HostEntry, HostPanel } from '@/features/host/HostPanel';
import {
  closeHostPanel,
  ensureLocalServer,
  hostsOn,
  isHosting,
  isThisComputer,
  openHostPanel,
  quitApp,
  useHost,
} from '@/features/host/host-store';
import { connectToServer, lastNoticeId, replaceNoticesSince, reportConnectFailure } from '@/state/session';
import { useApp } from '@/state/app';
import { usePrefs, type ServerEntry } from '@/state/prefs';
import { AccountDialog } from './AccountDialog';

interface ShowcaseCard {
  name: string;
  set: string;
  number: string;
}

/** Landing screen: a quiet, art-forward backdrop and a single focused connect form. */

export function HomeScreen() {
  const prefs = usePrefs(
    useShallow((s) => ({
      servers: s.servers,
      patch: s.patch,
      upsertServer: s.upsertServer,
      removeServer: s.removeServer,
    })),
  );
  const connection = useApp((s) => s.connection);
  const dbReady = useApp((s) => s.cardDatabaseReady);
  const version = useApp((s) => s.bridgeVersion);
  const [username, setUsername] = useState(() => usePrefs.getState().username);
  const [password, setPassword] = useState('');
  const [serverId, setServerId] = useState(() => usePrefs.getState().lastServerId);
  const [editing, setEditing] = useState<ServerEntry | null>(null);
  const [account, setAccount] = useState<'register' | 'reset' | null>(null);
  const [confirmQuit, setConfirmQuit] = useState(false);
  /** Connect is starting this computer's server first (ensureLocalServer) */
  const [starting, setStarting] = useState(false);
  const appMode = useHost((s) => s.appMode);
  const quit = useHost((s) => s.quit);
  const hosting = useHost((s) => isHosting(s.status));
  const server = prefs.servers.find((s) => s.id === serverId) ?? prefs.servers[0];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!server || !username.trim()) return;
    prefs.patch({ username: username.trim(), lastServerId: server.id });
    // a server on this computer: the one already running there, or Host a server starts one first
    if (isThisComputer(server.host)) {
      setStarting(true);
      const problem = await ensureLocalServer(server.port).finally(() => setStarting(false));
      if (problem) {
        useApp.getState().notify({ tone: 'danger', title: problem });
        return;
      }
    }
    const before = lastNoticeId();
    const result = await connectToServer(server, username.trim(), password);
    if (result.ok) closeHostPanel();
    else if (isThisComputer(server.host) && !hostsOn(server.port))
      // something else holds the port, so Archmage can't host there: say what to do instead (in place of the
      // session's "likely offline")
      replaceNoticesSince(before, {
        tone: 'danger',
        title: `Another program on this computer uses port ${server.port} and didn't let you in. Close it, or give Local server another port.`,
      });
    else reportConnectFailure(result.error, before);
  };

  return (
    <div className="relative flex h-full overflow-hidden">
      <ArtBackdrop />
      <div className="relative z-10 flex w-full max-w-[34rem] flex-col justify-center px-10 py-12 lg:px-16">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: [0.05, 0.7, 0.1, 1] }}
        >
          <Wordmark />
          <p className="mt-3 max-w-sm text-[15px] leading-relaxed text-fg-2">
            Every card. Every rule. A table worth sitting down at.
          </p>

          <form onSubmit={submit} className="mt-10 flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium text-fg-2">Server</span>
              <div className="flex flex-col gap-1.5">
                {prefs.servers.map((entry) => (
                  <ServerOption
                    key={entry.id}
                    server={entry}
                    selected={entry.id === server?.id}
                    onSelect={() => setServerId(entry.id)}
                    onEdit={() => setEditing(entry)}
                  />
                ))}
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setEditing({ id: crypto.randomUUID(), name: '', host: '', port: 17171 })}
                    className="flex h-9 cursor-pointer items-center gap-2 rounded-sm px-3 text-sm text-fg-muted transition-colors hover:bg-white/4 hover:text-fg-2"
                  >
                    <Plus className="size-4" /> Add server
                  </button>
                  <HostEntry onOpen={openHostPanel} />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Username">
                <div className="relative">
                  <UserRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-muted" />
                  <Input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    autoFocus
                    autoComplete="username"
                    className="pl-9"
                    placeholder="Planeswalker"
                    maxLength={14}
                  />
                </div>
              </Field>
              <Field label="Password">
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-muted" />
                  <Input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    className="pl-9"
                    placeholder="Optional"
                  />
                </div>
              </Field>
            </div>

            <div className="flex flex-col items-stretch gap-2">
              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                loading={connection === 'connecting' || starting}
                disabled={!username.trim()}
              >
                Connect
              </Button>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" size="lg" onClick={() => setAccount('register')}>
                  Create account
                </Button>
                <Button variant="outline" size="lg" onClick={() => setAccount('reset')}>
                  Forgot password
                </Button>
              </div>
            </div>
          </form>
        </motion.div>

        <div className="mt-auto flex flex-col items-start gap-2 pt-10 text-xs text-fg-muted">
          {/* the deck editor needs no server (MageFrame's "Deck Editor" button) */}
          <div className="-ml-2.5 flex items-center gap-0.5">
            <Button variant="ghost" size="sm" disabled={!dbReady} onClick={openFreeEditor}>
              <Layers className="size-3.5" /> Deck editor
            </Button>
            <Button variant="ghost" size="sm" onClick={openPreferences}>
              <SlidersHorizontal className="size-3.5" /> Preferences
            </Button>
            {appMode ? (
              <Button variant="ghost" size="sm" onClick={() => setConfirmQuit(true)}>
                <Power className="size-3.5" /> Quit Archmage
              </Button>
            ) : null}
          </div>
          <div className="flex items-center gap-3 whitespace-nowrap">
            <span>{version ? `XMage ${version.split(' ')[0]}` : 'Starting bridge…'}</span>
            <span className="size-1 rounded-full bg-fg-muted/50" />
            <span className="flex items-center gap-1.5">
              {dbReady ? (
                <span className="size-1.5 rounded-full bg-success" />
              ) : (
                <Spinner className="size-3" />
              )}
              {dbReady ? 'Card database ready' : 'Building card database…'}
            </span>
          </div>
        </div>
      </div>

      {editing ? (
        <ServerDialog
          server={editing}
          onClose={() => setEditing(null)}
          onSave={(entry) => {
            prefs.upsertServer(entry);
            setServerId(entry.id);
            setEditing(null);
          }}
          onDelete={
            prefs.servers.some((s) => s.id === editing.id) && prefs.servers.length > 1
              ? () => {
                  prefs.removeServer(editing.id);
                  setEditing(null);
                }
              : undefined
          }
        />
      ) : null}
      <HostPanel username={username} onUseServer={setServerId} />
      <ConfirmDialog
        open={confirmQuit}
        onOpenChange={setConfirmQuit}
        title="Quit Archmage?"
        body={
          hosting
            ? 'This also stops the server you are hosting: anyone playing on it is disconnected.'
            : 'Archmage stops running on this computer. Start it again to play.'
        }
        action="Quit"
        onConfirm={quitApp}
      />
      {quit ? <QuitScreen /> : null}
      {account && server ? (
        <AccountDialog mode={account} server={server} username={username} onClose={() => setAccount(null)} />
      ) : null}
    </div>
  );
}

/** after Quit: the bridge is gone, so the page has nothing left to do */
function QuitScreen() {
  return (
    <div className="fixed inset-0 z-[60] flex flex-col items-center justify-center gap-4 bg-bg-0 text-center">
      <Wordmark />
      <p className="text-[15px] text-fg-2">Archmage has closed. You can close this tab.</p>
    </div>
  );
}

export function Wordmark({ size = 'lg' }: { size?: 'sm' | 'lg' }) {
  return (
    <div className="flex items-center gap-3">
      <Sigil className={size === 'lg' ? 'size-11' : 'size-6'} />
      <h1
        className={clsx(
          'bg-gradient-to-b from-[#f3dfae] via-accent to-[#a87d2c] bg-clip-text font-display font-bold tracking-[0.14em] text-transparent',
          size === 'lg' ? 'text-[2.6rem] leading-none' : 'text-base',
        )}
      >
        ARCHMAGE
      </h1>
    </div>
  );
}

/** The app mark: a faceted star inside a ring, drawn in gold. */
export function Sigil({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <defs>
        <linearGradient id="sigil-gold" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f3dfae" />
          <stop offset="0.5" stopColor="#e2b356" />
          <stop offset="1" stopColor="#a87d2c" />
        </linearGradient>
      </defs>
      <circle cx="24" cy="24" r="21" fill="none" stroke="url(#sigil-gold)" strokeWidth="1.5" opacity="0.7" />
      <path d="M24 6 L28 20 L42 24 L28 28 L24 42 L20 28 L6 24 L20 20 Z" fill="url(#sigil-gold)" />
      <path d="M24 14 L26 22 L34 24 L26 26 L24 34 L22 26 L14 24 L22 22 Z" fill="#14161a" opacity="0.55" />
    </svg>
  );
}

function ServerOption({
  server,
  selected,
  onSelect,
  onEdit,
}: {
  server: ServerEntry;
  selected: boolean;
  onSelect: () => void;
  onEdit: () => void;
}) {
  return (
    <div
      role="radio"
      aria-checked={selected}
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter' ? (e.preventDefault(), onSelect()) : undefined)}
      className={clsx(
        'group flex h-12 cursor-pointer items-center gap-3 rounded-md px-3 transition-[background-color,box-shadow] duration-150',
        selected
          ? 'bg-bg-2/90 shadow-[inset_0_0_0_1px_rgb(226_179_86/0.55)]'
          : 'bg-bg-1/70 shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-bg-2/80',
      )}
    >
      <span
        className={clsx(
          'flex size-4 items-center justify-center rounded-full shadow-[inset_0_0_0_1.5px_currentColor]',
          selected ? 'text-accent' : 'text-fg-muted',
        )}
      >
        {selected ? <span className="size-2 rounded-full bg-accent" /> : null}
      </span>
      <Server className="size-4 text-fg-muted" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium text-fg">{server.name || server.host}</span>
        <span className="truncate font-mono text-[11px] text-fg-muted">
          {server.host}:{server.port}
        </span>
      </span>
      <Button
        variant="ghost"
        size="sm"
        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        onClick={(e) => {
          e.stopPropagation();
          onEdit();
        }}
      >
        Edit
      </Button>
    </div>
  );
}

function ServerDialog({
  server,
  onClose,
  onSave,
  onDelete,
}: {
  server: ServerEntry;
  onClose: () => void;
  onSave: (server: ServerEntry) => void;
  onDelete?: (() => void) | undefined;
}) {
  const [draft, setDraft] = useState(server);
  const valid = draft.host.trim().length > 0 && draft.port > 0 && draft.port < 65536;
  return (
    <Dialog
      open
      onOpenChange={(open) => (!open ? onClose() : undefined)}
      title={server.host ? 'Edit server' : 'Add server'}
      width="sm"
      footer={
        <>
          {onDelete ? (
            <Button variant="danger" onClick={onDelete}>
              <Trash2 className="size-4" /> Remove
            </Button>
          ) : null}
          <Button
            variant="primary"
            disabled={!valid}
            onClick={() =>
              onSave({ ...draft, host: draft.host.trim(), name: draft.name.trim() || draft.host.trim() })
            }
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Field label="Name">
          <Input
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            placeholder="My server"
          />
        </Field>
        <div className="grid grid-cols-[1fr_7rem] gap-3">
          <Field label="Host">
            <Input
              value={draft.host}
              onChange={(e) => setDraft({ ...draft, host: e.target.value })}
              placeholder="example.org"
            />
          </Field>
          <Field label="Port">
            <Input
              type="number"
              value={draft.port}
              onChange={(e) => setDraft({ ...draft, port: Number(e.target.value) })}
            />
          </Field>
        </div>
      </div>
    </Dialog>
  );
}

/** Slowly drifting columns of art crops, in full colour on the right and faded to dark behind the form. */
function ArtBackdrop() {
  const dbReady = useApp((s) => s.cardDatabaseReady);
  const [art, setArt] = useState<ShowcaseCard[]>([]);
  useEffect(() => {
    if (!dbReady) return;
    cards<ShowcaseCard[]>('getShowcase', 18)
      .then(setArt)
      .catch(() => setArt([]));
  }, [dbReady]);
  const columns = [0, 1, 2].map((c) => art.filter((_, i) => i % 3 === c));
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden bg-bg-0">
      <div className="absolute inset-y-0 right-0 flex w-[62%] [transform-origin:center] rotate-[-8deg] gap-4 max-lg:w-full max-lg:opacity-25">
        {columns.map((column, c) => (
          <div
            key={c}
            className="flex flex-1 flex-col gap-4"
            // the drift keyframes live in index.css, which also stills them for reduced motion
            style={{
              animation: `drift-${c % 2 ? 'down' : 'up'} 90s linear infinite`,
              marginTop: c === 1 ? '-12rem' : '-4rem',
            }}
          >
            {[...column, ...column].map((card, i) => (
              <img
                key={`${card.set}-${card.number}-${i}`}
                src={imageUrl({ ...card, imageNumber: 0 }, 'art_crop')}
                alt=""
                className="aspect-[4/3] w-full rounded-md object-cover opacity-0 shadow-card transition-opacity duration-1000"
                onLoad={(e) => (e.currentTarget.style.opacity = '1')}
              />
            ))}
          </div>
        ))}
      </div>
      {/* dark behind the form (it ends 480px in), clear soon after it, however wide the window */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,var(--color-bg-0)_500px,rgb(12_13_16/0.6)_560px,rgb(12_13_16/0)_660px)]" />
      <div className="absolute inset-0 bg-gradient-to-t from-bg-0/70 via-transparent via-25% to-bg-0/30 [mask-image:linear-gradient(to_right,black_500px,transparent_660px)]" />
    </div>
  );
}
