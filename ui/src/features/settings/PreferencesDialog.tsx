/**
 * Preferences (PreferencesDialog, docs/spec/client-behavior.md §9). Everything is edited on a copy: Save keeps it
 * and sends the whole UserData to the server (updatePreferencesForServer, a no-op when offline); closing without
 * saving drops the changes. Choosing an avatar is the exception: it is kept and sent at once, as before.
 *
 * Sections: the server's game settings (the old Main tab's game options), phases and priority, the avatar, and
 * this client's own display, sound and chat/log settings. The old GUI size, theme, image and network tabs
 * configured the Swing client and have no counterpart here.
 */
import {
  bindingFrom,
  bindingText,
  DEFAULT_ALT_HOTKEYS,
  DEFAULT_HOTKEYS,
  HOTKEY_LABELS,
  rebind,
  SCOPE_LABELS,
  type HotkeyScope,
  type HotkeySet,
  type KeyBinding,
} from '@/state/hotkeys';
import clsx from 'clsx';
import {
  Check,
  Gamepad2,
  Keyboard,
  ListChecks,
  MessageSquareText,
  Monitor,
  UserRound,
  Users,
  Volume2,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { AVATAR_IDS, avatarUrl } from '@/components/mtg/avatars';
import {
  Button,
  Dialog,
  SectionTitle,
  Segmented,
  Spinner,
  Switch,
  Tooltip,
} from '@/components/ui/primitives';
import { useTableSurfaces } from '@/features/game/table-backgrounds';
import { useCustomImages } from '@/state/customImages';
import { AddPictureTile, DeleteMenu } from './PictureUpload';
import { customTableId, removePicture } from '@/state/customImages';
import type { TableSurface } from '@/features/game/table-backgrounds';
import { useApp } from '@/state/app';
import {
  PLAYER_COLORS,
  usePrefs,
  type CardSize,
  type Prefs,
  type SoundGroups,
  type TableBackground,
} from '@/state/prefs';
import type { ProfanityLevel } from '@/state/profanity';
import { gamePrefs, pushPreferencesToServer, type StopStep, type StopTurn } from '@/state/session';
import { closePreferences, usePreferencesDialog } from './preferences-store';

/** ClientSettings.GamePrefs: the UserData the server keeps (§1.4) */
export interface ServerPrefs {
  avatarId: number;
  allowRequestShowHandCards: boolean;
  confirmEmptyManaPool: boolean;
  askMoveToGraveOrder: boolean;
  passPriorityCast: boolean;
  passPriorityActivation: boolean;
  autoOrderTrigger: boolean;
  autoTargetLevel: number;
  useSameSettingsForReplacementEffects: boolean;
  yourTurn: Record<StopStep, boolean>;
  opponentTurn: Record<StopStep, boolean>;
  stopOnDeclareAttackers: boolean;
  stopOnDeclareBlockersWithAnyPermanents: boolean;
  stopOnDeclareBlockersWithZeroPermanents: boolean;
  stopOnAllMainPhases: boolean;
  stopOnAllEndPhases: boolean;
  stopOnStackNewObjects: boolean;
  [key: string]: unknown;
}

/** this client's settings edited here */
const CLIENT_KEYS = [
  'uiScale',
  'reducedMotion',
  'hoverDelayMs',
  'battlefieldCardSize',
  'handScroll',
  'tableBackground',
  'profanityFilter',
  'myColor',
  'gameLogAutoSave',
  'draftLogAutoSave',
  'draftLimitedAutoSave',
  'sounds',
  'soundVolume',
  'hotkeys',
  'hotkeysAlt',
] as const;
type ClientPrefs = Pick<Prefs, (typeof CLIENT_KEYS)[number]>;

const clientPrefs = (): ClientPrefs => {
  const all = usePrefs.getState();
  return Object.fromEntries(CLIENT_KEYS.map((k) => [k, all[k]])) as ClientPrefs;
};

type Section = 'game' | 'phases' | 'hotkeys' | 'avatar' | 'display' | 'sound' | 'chat';
const SECTIONS: { id: Section; label: string; icon: LucideIcon }[] = [
  { id: 'game', label: 'Game', icon: Gamepad2 },
  { id: 'phases', label: 'Phases & priority', icon: ListChecks },
  { id: 'hotkeys', label: 'Hotkeys', icon: Keyboard },
  { id: 'avatar', label: 'Avatar', icon: UserRound },
  { id: 'display', label: 'Display', icon: Monitor },
  { id: 'sound', label: 'Sound', icon: Volume2 },
  { id: 'chat', label: 'Chat & logs', icon: MessageSquareText },
];

export function PreferencesDialog() {
  const open = usePreferencesDialog((s) => s.open);
  return open ? <PreferencesBody /> : null;
}

function PreferencesBody() {
  const [section, setSection] = useState<Section>('game');
  const [server, setServer] = useState<ServerPrefs | null>(null);
  const [client, setClient] = useState<ClientPrefs>(clientPrefs);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    void gamePrefs().then((p) => live && setServer(p as ServerPrefs));
    return () => {
      live = false;
    };
  }, []);

  const setS = <K extends keyof ServerPrefs>(key: K, value: ServerPrefs[K]) =>
    setServer((s) => (s ? { ...s, [key]: value } : s));
  const setC = <K extends keyof ClientPrefs>(key: K, value: ClientPrefs[K]) =>
    setClient((c) => ({ ...c, [key]: value }));

  /** the avatar is kept and sent at once (PreferencesDialog's avatar click) */
  const chooseAvatar = (id: number) => {
    setS('avatarId', id);
    const prefs = usePrefs.getState();
    prefs.set('userData', { ...(prefs.userData ?? {}), avatarId: id });
    pushPreferencesToServer().catch(reportError);
  };

  const save = async () => {
    if (!server) return;
    setSaving(true);
    usePrefs.getState().patch({ ...client, userData: server });
    try {
      await pushPreferencesToServer();
      closePreferences();
    } catch (err) {
      reportError(err);
    } finally {
      setSaving(false);
    }
  };

  const current = SECTIONS.find((s) => s.id === section)!;
  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? undefined : closePreferences())}
      title="Preferences"
      width="xl"
      footer={
        <>
          <Button variant="secondary" className="flex-1" onClick={closePreferences}>
            Cancel
          </Button>
          <Button
            variant="primary"
            className="flex-1"
            onClick={() => void save()}
            loading={saving}
            disabled={!server}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="flex h-[min(34rem,64vh)] gap-6">
        <nav
          aria-label="Preference sections"
          className="flex w-48 shrink-0 flex-col gap-0.5 border-r border-line pr-4"
        >
          {SECTIONS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={id === section ? 'page' : undefined}
              onClick={() => setSection(id)}
              className={clsx(
                'flex h-9 cursor-pointer items-center gap-2.5 rounded-sm px-2.5 text-left text-sm transition-colors',
                id === section ? 'bg-white/[0.06] text-fg' : 'text-fg-2 hover:bg-white/[0.03] hover:text-fg',
              )}
            >
              <Icon className={clsx('size-4', id === section ? 'text-accent' : 'text-fg-muted')} />
              {label}
            </button>
          ))}
        </nav>
        <div className="min-w-0 flex-1 overflow-y-auto pr-1">
          <header className="mb-4">
            <h3 className="font-display text-lg font-semibold tracking-wide text-fg">{current.label}</h3>
          </header>
          {!server && (section === 'game' || section === 'phases' || section === 'avatar') ? (
            <div className="flex justify-center py-12">
              <Spinner />
            </div>
          ) : section === 'game' ? (
            <GameSection prefs={server!} set={setS} />
          ) : section === 'phases' ? (
            <PhasesSection prefs={server!} set={setS} />
          ) : section === 'avatar' ? (
            <AvatarSection selected={server!.avatarId} onChoose={chooseAvatar} />
          ) : section === 'display' ? (
            <DisplaySection prefs={client} set={setC} />
          ) : section === 'hotkeys' ? (
            <HotkeysSection prefs={client} set={setC} />
          ) : section === 'sound' ? (
            <SoundSection prefs={client} set={setC} />
          ) : (
            <ChatSection prefs={client} set={setC} />
          )}
        </div>
      </div>
    </Dialog>
  );
}

function reportError(err: unknown) {
  // PreferencesDialog's flush failure
  useApp
    .getState()
    .showMessage('Error', `Error: couldn't save preferences. Please try once again.\n\n${String(err)}`);
}

/* ------------------------------------------------------------------ rows */

function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="mb-5">
      {title ? (
        <SectionTitle as="h4" className="mb-1.5">
          {title}
        </SectionTitle>
      ) : null}
      <div className="divide-y divide-line rounded-lg bg-bg-1/60 shadow-[inset_0_0_0_1px_var(--color-line)]">
        {children}
      </div>
    </section>
  );
}

/** a switch's row is its label (clicking the text toggles it); other controls' rows are not */
function Row({
  label,
  hint,
  control,
  labelled = false,
}: {
  label: ReactNode;
  hint?: ReactNode;
  control: ReactNode;
  labelled?: boolean;
}) {
  const Tag = labelled ? 'label' : 'div';
  return (
    <Tag className="flex items-center justify-between gap-6 px-4 py-3">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-sm text-fg">{label}</span>
        {hint ? <span className="text-xs leading-snug text-fg-muted">{hint}</span> : null}
      </span>
      <span className="shrink-0">{control}</span>
    </Tag>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <Row
      labelled
      label={label}
      hint={hint}
      control={
        <Switch
          checked={checked}
          onChange={onChange}
          ariaLabel={typeof label === 'string' ? label : undefined}
        />
      }
    />
  );
}

type SetServer = <K extends keyof ServerPrefs>(key: K, value: ServerPrefs[K]) => void;
type SetClient = <K extends keyof ClientPrefs>(key: K, value: ClientPrefs[K]) => void;

/* ------------------------------------------------------------------ sections */

const TARGET_LEVELS = [
  { value: '0', label: 'Off' },
  { value: '1', label: 'Most' },
  { value: '2', label: 'All' },
] as const;

function GameSection({ prefs, set }: { prefs: ServerPrefs; set: SetServer }) {
  return (
    <>
      <Group>
        <Toggle
          label="Allow requests to see your hand"
          hint="Players and spectators of your matches can ask to see your hand cards; you still decide each time."
          checked={prefs.allowRequestShowHandCards}
          onChange={(v) => set('allowRequestShowHandCards', v)}
        />
        <Toggle
          label="Confirm passing with mana in your pool"
          hint="Ask before passing priority on an empty stack while you still have mana in your mana pool."
          checked={prefs.confirmEmptyManaPool}
          onChange={(v) => set('confirmEmptyManaPool', v)}
        />
        <Toggle
          label="Choose the order cards go to your graveyard"
          hint="When several cards go to the graveyard at the same time, you set their order."
          checked={prefs.askMoveToGraveOrder}
          onChange={(v) => set('askMoveToGraveOrder', v)}
        />
        <Row
          label="Auto-choose targets"
          hint={
            <>
              When there is only one possible outcome, the targets can be chosen for you. <b>Off</b>: you
              choose every target. <b>Most</b>: all but feel-bad effects (discard, destroy, sacrifice, exile)
              that target you, a card you own, or a permanent or spell you control. <b>All</b>: everything
              that can be automated.
            </>
          }
          control={
            <Segmented<'0' | '1' | '2'>
              size="sm"
              value={String(prefs.autoTargetLevel) as '0' | '1' | '2'}
              onChange={(v) => set('autoTargetLevel', Number(v))}
              options={TARGET_LEVELS.map((t) => ({ value: t.value, label: t.label }))}
            />
          }
        />
      </Group>
      <Group title="Triggers and replacement effects">
        <Toggle
          label="Auto-order identical triggers"
          hint="Triggers with the same rules text go on the stack in the default order. You can change this during a game."
          checked={prefs.autoOrderTrigger}
          onChange={(v) => set('autoOrderTrigger', v)}
        />
        <Toggle
          label="Same replacement-effect choice for cards with the same name"
          hint="An auto-choice you set up for one card applies to all others with its name. You can change this during a game."
          checked={prefs.useSameSettingsForReplacementEffects}
          onChange={(v) => set('useSameSettingsForReplacementEffects', v)}
        />
      </Group>
    </>
  );
}

const STEPS: { key: StopStep; label: string }[] = [
  { key: 'upkeep', label: 'Upkeep' },
  { key: 'draw', label: 'Draw' },
  { key: 'main1', label: 'Main 1' },
  { key: 'beforeCombat', label: 'Before combat' },
  { key: 'endOfCombat', label: 'End of combat' },
  { key: 'main2', label: 'Main 2' },
  { key: 'endOfTurn', label: 'End of turn' },
];

function PhasesSection({ prefs, set }: { prefs: ServerPrefs; set: SetServer }) {
  const toggle = (turn: StopTurn, step: StopStep) =>
    set(turn, { ...prefs[turn], [step]: !prefs[turn][step] });
  return (
    <>
      <Group title="Stop at these steps (when no skip is active)">
        <div className="grid grid-cols-[1fr_7.5rem_7.5rem] items-center px-4 py-2 text-xs font-medium text-fg-muted">
          <span>Step</span>
          <span className="text-center">Your turn</span>
          <span className="text-center">Opponents’ turns</span>
        </div>
        {STEPS.map((s) => (
          <div
            key={s.key}
            className="grid grid-cols-[1fr_7.5rem_7.5rem] items-center px-4 py-1.5 text-sm text-fg"
          >
            <span>{s.label}</span>
            {(['yourTurn', 'opponentTurn'] as const).map((turn) => (
              <span key={turn} className="flex justify-center">
                <CheckBox
                  checked={prefs[turn][s.key]}
                  onChange={() => toggle(turn, s.key)}
                  label={`${s.label}, ${turn === 'yourTurn' ? 'your turn' : 'opponents’ turns'}`}
                />
              </span>
            ))}
          </div>
        ))}
      </Group>
      <Group title="Skips">
        <Toggle
          label="Stop skipping at declare attackers"
          hint="If you have creatures that can attack."
          checked={prefs.stopOnDeclareAttackers}
          onChange={(v) => set('stopOnDeclareAttackers', v)}
        />
        <Toggle
          label="Stop skipping when attacked, if you can block"
          hint="When attacked and at declare blockers, if any blockers are available."
          checked={prefs.stopOnDeclareBlockersWithAnyPermanents}
          onChange={(v) => set('stopOnDeclareBlockersWithAnyPermanents', v)}
        />
        <Toggle
          label="Stop skipping when attacked, even with no blockers"
          checked={prefs.stopOnDeclareBlockersWithZeroPermanents}
          onChange={(v) => set('stopOnDeclareBlockersWithZeroPermanents', v)}
        />
        <Toggle
          label="Skip to stack resolved (F10) stops on new objects"
          hint="On: stop when something new is added to the stack. Off: stop when the stack is empty."
          checked={prefs.stopOnStackNewObjects}
          onChange={(v) => set('stopOnStackNewObjects', v)}
        />
        <Toggle
          label="Skip to main step (F7) stops on every main step"
          hint="On: any player’s main steps. Off: only your own."
          checked={prefs.stopOnAllMainPhases}
          onChange={(v) => set('stopOnAllMainPhases', v)}
        />
        <Toggle
          label="Skip to end step (F5) stops on every end step"
          hint="On: any player’s end steps. Off: only opponents’."
          checked={prefs.stopOnAllEndPhases}
          onChange={(v) => set('stopOnAllEndPhases', v)}
        />
      </Group>
      <Group title="Priority">
        <Toggle
          label="Pass priority after casting a spell"
          hint="Priority is passed for you once you have put a spell on the stack."
          checked={prefs.passPriorityCast}
          onChange={(v) => set('passPriorityCast', v)}
        />
        <Toggle
          label="Pass priority after activating an ability"
          hint="Priority is passed for you once you have put an activated ability on the stack."
          checked={prefs.passPriorityActivation}
          onChange={(v) => set('passPriorityActivation', v)}
        />
      </Group>
    </>
  );
}

function CheckBox({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={clsx(
        'grid size-5 cursor-pointer place-items-center rounded-[5px] transition-colors',
        checked
          ? 'bg-accent text-on-accent'
          : 'bg-bg-0/60 shadow-[inset_0_0_0_1px_var(--color-line-strong)] hover:shadow-[inset_0_0_0_1px_var(--color-fg-muted)]',
      )}
    >
      {checked ? <Check className="size-3.5" strokeWidth={3} /> : null}
    </button>
  );
}

function AvatarSection({ selected, onChoose }: { selected: number; onChoose: (id: number) => void }) {
  const pictures = useCustomImages((s) => s.avatar);
  const own = usePrefs((s) => s.customAvatar);
  const setOwn = (id: string | null) => usePrefs.getState().set('customAvatar', id);
  return (
    <Group>
      <div
        role="radiogroup"
        aria-label="Avatar"
        className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-3 p-4"
      >
        {AVATAR_IDS.map((id) => (
          <DeleteMenu key={id}>
            <AvatarTile
              src={avatarUrl(id)}
              label={`Avatar ${id}`}
              selected={!own && id === selected}
              shown={!!own && id === selected}
              onSelect={() => {
                setOwn(null);
                onChoose(id);
              }}
            />
          </DeleteMenu>
        ))}
        {pictures.map((p, i) => (
          <DeleteMenu key={p.id} onDelete={() => removePicture('avatar', p.id)}>
            <AvatarTile
              src={p.url}
              label={`Your picture ${i + 1}`}
              selected={own === p.id}
              onSelect={() => setOwn(p.id)}
            />
          </DeleteMenu>
        ))}
        <AddPictureTile kind="avatar" onAdded={setOwn} shape="aspect-square rounded-lg" />
      </div>
    </Group>
  );
}

/** an avatar to pick; `shown`: the built-in one other players see while you show a picture of your own */
function AvatarTile({
  src,
  label,
  selected,
  shown = false,
  onSelect,
  ...rest
}: {
  src: string;
  label: string;
  selected: boolean;
  shown?: boolean;
  onSelect: () => void;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      type="button"
      role="radio"
      aria-checked={selected}
      aria-label={label}
      onClick={onSelect}
      className={clsx(
        'relative aspect-square cursor-pointer overflow-hidden rounded-lg transition-[box-shadow,transform] duration-150 hover:-translate-y-0.5',
        selected
          ? 'shadow-[0_0_0_2px_var(--color-accent),0_6px_18px_rgb(0_0_0/0.5)]'
          : 'shadow-[0_0_0_1px_var(--color-line-strong)] hover:shadow-[0_0_0_1px_var(--color-fg-muted)]',
      )}
    >
      <img src={src} alt="" className="size-full object-cover" draggable={false} />
      {selected ? (
        <span className="absolute right-1 bottom-1 grid size-5 place-items-center rounded-full bg-accent text-on-accent shadow-pop">
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      ) : shown ? (
        <Tooltip content="Other players see this one, except on servers hosted with Archmage">
          <span className="absolute right-1 bottom-1 grid size-5 place-items-center rounded-full bg-bg-0/85 text-fg shadow-pop">
            <Users
              className="size-3"
              aria-label="Other players see this one, except on servers hosted with Archmage"
            />
          </span>
        </Tooltip>
      ) : null}
    </button>
  );
}

const SCALES = ['0.9', '1', '1.1', '1.25'] as const;
const CARD_SIZES: { value: CardSize; label: string }[] = [
  { value: 'sm', label: 'Small' },
  { value: 'md', label: 'Medium' },
  { value: 'lg', label: 'Large' },
];

/**
 * The table surfaces as tiles to pick from, then your own pictures (any number, only you see them) and a tile to add
 * one. Right-click one of your pictures to delete it; the built-in surfaces stay.
 */
function TableSection({ prefs, set }: { prefs: ClientPrefs; set: SetClient }) {
  const surfaces = useTableSurfaces();
  const remove = (id: TableBackground) => {
    if (prefs.tableBackground === id) set('tableBackground', 'walnut');
    return removePicture('table', id.slice('custom:'.length));
  };
  return (
    <Group title="Table">
      <div role="radiogroup" aria-label="Table" className="grid grid-cols-4 gap-3 p-4">
        {surfaces.map((t) => (
          <DeleteMenu key={t.id} onDelete={t.id.startsWith('custom:') ? () => remove(t.id) : undefined}>
            <TableTile
              surface={t}
              selected={t.id === prefs.tableBackground}
              onSelect={() => set('tableBackground', t.id)}
            />
          </DeleteMenu>
        ))}
        <AddPictureTile
          kind="table"
          onAdded={(id) => set('tableBackground', customTableId(id))}
          shape="aspect-[16/10] rounded-md"
          label="Add picture"
        />
      </div>
    </Group>
  );
}

function TableTile({
  surface,
  selected,
  onSelect,
  ...rest
}: {
  surface: TableSurface;
  selected: boolean;
  onSelect: () => void;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className="group flex cursor-pointer flex-col items-start gap-1.5 text-left"
    >
      <span
        style={surface.style}
        className={clsx(
          'relative block aspect-[16/10] w-full rounded-md transition-shadow',
          surface.className,
          selected
            ? 'shadow-[0_0_0_2px_var(--color-accent)]'
            : 'shadow-[inset_0_0_0_1px_var(--color-line-strong)] group-hover:shadow-[inset_0_0_0_1px_var(--color-fg-muted)]',
        )}
      >
        {selected ? (
          <span className="absolute right-1 bottom-1 grid size-5 place-items-center rounded-full bg-accent text-on-accent shadow-pop">
            <Check className="size-3.5" strokeWidth={3} />
          </span>
        ) : null}
      </span>
      <span className={clsx('text-xs', selected ? 'text-fg' : 'text-fg-2')}>{surface.label}</span>
    </button>
  );
}

function DisplaySection({ prefs, set }: { prefs: ClientPrefs; set: SetClient }) {
  const scale = (SCALES.find((s) => Number(s) === prefs.uiScale) ?? '1') as (typeof SCALES)[number];
  return (
    <>
      <Group>
        <Row
          label="Interface size"
          hint="Text and controls throughout the app."
          control={
            <Segmented
              size="sm"
              value={scale}
              onChange={(v) => set('uiScale', Number(v))}
              options={SCALES.map((s) => ({ value: s, label: `${Math.round(Number(s) * 100)}%` }))}
            />
          }
        />
        <Row
          label="Battlefield card size"
          control={
            <Segmented
              size="sm"
              value={prefs.battlefieldCardSize}
              onChange={(v) => set('battlefieldCardSize', v)}
              options={CARD_SIZES}
            />
          }
        />
        <Toggle
          label="Scroll a full hand"
          hint="When your hand holds more cards than fit side by side, they wrap into rows you scroll instead of overlapping."
          checked={prefs.handScroll}
          onChange={(v) => set('handScroll', v)}
        />
        <Row
          label="Card preview delay"
          hint="How long you point at a card in a game before its large preview opens."
          control={
            <span className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={1500}
                step={50}
                value={prefs.hoverDelayMs}
                onChange={(e) => set('hoverDelayMs', Number(e.target.value))}
                aria-label="Card preview delay"
                className="w-40 accent-[var(--color-accent)]"
              />
              <span className="tabular w-14 text-right text-sm text-fg-2">{prefs.hoverDelayMs} ms</span>
            </span>
          }
        />
        <Toggle
          label="Reduce motion"
          hint="Fewer animations: cards and dialogs appear without moving."
          checked={prefs.reducedMotion}
          onChange={(v) => set('reducedMotion', v)}
        />
      </Group>
      <TableSection prefs={prefs} set={set} />
    </>
  );
}

/**
 * Every keyboard shortcut, by where it works: two keys per action (each a key plus Ctrl, Alt or Shift); a key taken
 * by another action in the same place leaves it there.
 */
function HotkeysSection({ prefs, set }: { prefs: ClientPrefs; set: SetClient }) {
  const all: HotkeySet = {
    first: { ...DEFAULT_HOTKEYS, ...prefs.hotkeys },
    second: { ...DEFAULT_ALT_HOTKEYS, ...prefs.hotkeysAlt },
  };
  const save = (next: HotkeySet) => {
    set('hotkeys', next.first);
    set('hotkeysAlt', next.second);
  };
  return (
    <>
      <p className="mb-4 text-xs text-fg-muted">
        Click a key, then press the new one (with Ctrl, Alt or Shift if you like). Esc keeps the old key;
        Backspace removes it.
      </p>
      {(Object.keys(SCOPE_LABELS) as HotkeyScope[]).map((scope) => (
        <Group key={scope} title={SCOPE_LABELS[scope]}>
          {HOTKEY_LABELS.filter((h) => h.scope === scope).map(({ id, label }) => (
            <Row
              key={id}
              label={label}
              control={
                <div className="flex gap-1.5">
                  <KeyCapture
                    value={all.first[id]}
                    onChange={(b) => save(rebind(all, id, 'first', b))}
                    label={label}
                  />
                  <KeyCapture
                    value={all.second[id]}
                    onChange={(b) => save(rebind(all, id, 'second', b))}
                    label={`${label} (second key)`}
                  />
                </div>
              }
            />
          ))}
        </Group>
      ))}
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => save({ first: DEFAULT_HOTKEYS, second: DEFAULT_ALT_HOTKEYS })}
        >
          Reset all keys
        </Button>
      </div>
    </>
  );
}

/** a key's button: click, then press the new key (Esc keeps the old one, Backspace or Delete clears it) */
function KeyCapture({
  value,
  onChange,
  label,
}: {
  value: KeyBinding | null;
  onChange: (b: KeyBinding | null) => void;
  label: string;
}) {
  const [listening, setListening] = useState(false);
  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      // ahead of the dialog's own Esc and of everything else
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') return setListening(false);
      if ((e.key === 'Backspace' || e.key === 'Delete') && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        onChange(null);
        return setListening(false);
      }
      const next = bindingFrom(e);
      if (!next) return; // a modifier on its own: keep listening
      onChange(next);
      setListening(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [listening, onChange]);
  return (
    <button
      type="button"
      aria-label={`${label}: ${listening ? 'press a key' : bindingText(value)}`}
      onClick={() => setListening((l) => !l)}
      onBlur={() => setListening(false)}
      className={clsx(
        'tabular h-8 min-w-28 rounded-sm px-3 text-sm font-semibold transition-colors',
        listening
          ? 'bg-accent/15 text-accent shadow-[inset_0_0_0_1px_var(--color-accent)]'
          : value
            ? 'bg-bg-3 text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)] hover:bg-bg-4'
            : 'bg-bg-3 text-fg-muted shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-bg-4',
      )}
    >
      {listening ? 'Press a key…' : bindingText(value)}
    </button>
  );
}

/** the old Sounds tab: its four groups, plus how loud */
const SOUND_GROUPS: { key: keyof SoundGroups; label: string; hint: string }[] = [
  {
    key: 'game',
    label: 'Game sounds',
    hint: 'Attacks, blocks, permanents entering and leaving, taps, wins and losses.',
  },
  {
    key: 'skip',
    label: 'Skip button sounds',
    hint: 'Passing with the skip buttons or their keys, and the left answer button.',
  },
  {
    key: 'draft',
    label: 'Draft sounds',
    hint: 'Picks, new boosters and the countdown warnings while drafting or sideboarding.',
  },
  {
    key: 'other',
    label: 'Other sounds',
    hint: 'Players joining or leaving your table, your game or tournament starting, whispers and submitted decks.',
  },
];

function SoundSection({ prefs, set }: { prefs: ClientPrefs; set: SetClient }) {
  return (
    <>
      <Group>
        {SOUND_GROUPS.map((g) => (
          <Toggle
            key={g.key}
            label={g.label}
            hint={g.hint}
            checked={prefs.sounds[g.key]}
            onChange={(v) => set('sounds', { ...prefs.sounds, [g.key]: v })}
          />
        ))}
      </Group>
      <Group>
        <Row
          label="Volume"
          control={
            <span className="flex items-center gap-3">
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={prefs.soundVolume}
                onChange={(e) => set('soundVolume', Number(e.target.value))}
                aria-label="Volume"
                className="w-40 accent-[var(--color-accent)]"
              />
              <span className="tabular w-10 text-right text-sm text-fg-2">
                {Math.round(prefs.soundVolume * 100)}%
              </span>
            </span>
          }
        />
      </Group>
    </>
  );
}

const PROFANITY: { value: ProfanityLevel; label: string }[] = [
  { value: '0', label: 'Off' },
  { value: '1', label: 'On' },
  { value: '2', label: 'Strict' },
];

function ChatSection({ prefs, set }: { prefs: ClientPrefs; set: SetClient }) {
  return (
    <>
      <Group title="Chat">
        <Row
          label="Your colour"
          hint="Your name in chat and the game log, and your player badge. Other players see their own choices."
          control={
            <div role="radiogroup" aria-label="Your colour" className="flex flex-wrap justify-end gap-1.5">
              {PLAYER_COLORS.map((c) => (
                <Tooltip key={c.value} content={c.label}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={prefs.myColor === c.value}
                    aria-label={c.label}
                    onClick={() => set('myColor', c.value)}
                    className={clsx(
                      'grid size-6 cursor-pointer place-items-center rounded-full transition-[box-shadow,transform] duration-150 hover:scale-110',
                      prefs.myColor === c.value
                        ? 'shadow-[0_0_0_2px_var(--color-bg-2),0_0_0_4px_currentColor]'
                        : 'shadow-[inset_0_0_0_1px_rgb(0_0_0/0.25)]',
                    )}
                    style={{ background: c.value, color: c.value }}
                  >
                    {prefs.myColor === c.value ? (
                      <Check className="size-3.5 text-bg-0" strokeWidth={3} />
                    ) : null}
                  </button>
                </Tooltip>
              ))}
            </div>
          }
        />
        <Row
          label="Profanity filter"
          hint={
            <>
              Hides chat messages with swearing. Whispering yourself{' '}
              <code className="text-fg-2">profanity 0</code>, <code className="text-fg-2">1</code> or{' '}
              <code className="text-fg-2">2</code> also sets it.
            </>
          }
          control={
            <Segmented
              size="sm"
              value={prefs.profanityFilter}
              onChange={(v) => set('profanityFilter', v)}
              options={PROFANITY}
            />
          }
        />
      </Group>
      <Group title="Saved to the gamelogs folder">
        <Toggle
          label="Save game logs"
          hint="Each game’s log is saved when the game ends."
          checked={prefs.gameLogAutoSave}
          onChange={(v) => set('gameLogAutoSave', v)}
        />
        <Toggle
          label="Save draft logs"
          hint="Every pick of each draft."
          checked={prefs.draftLogAutoSave}
          onChange={(v) => set('draftLogAutoSave', v)}
        />
        <Toggle
          label="Save limited decks on submit"
          hint="A .dck file of each deck you submit after a draft or sealed."
          checked={prefs.draftLimitedAutoSave}
          onChange={(v) => set('draftLimitedAutoSave', v)}
        />
      </Group>
    </>
  );
}
