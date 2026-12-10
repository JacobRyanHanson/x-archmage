/**
 * Preferences (PreferencesDialog, docs/spec/client-behavior.md §9). Every change applies at once: this client's
 * settings are kept as they change, and the server's (UserData) are kept and sent to it a moment later
 * (updatePreferencesForServer, a no-op when offline), and again when the dialog closes. A gold dot marks a setting
 * not at its default; the footer resets the section shown.
 *
 * A search box looks through every section at once: sections without a match dim in the list, the rest show
 * their matching rows.
 *
 * Sections: the server's game settings (the old Main tab's game options), phases and priority, hotkeys, the avatar
 * and table, and this client's own display, sound and chat/log settings. The old GUI size, theme, image and network
 * tabs configured the Swing client and have no counterpart here.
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
  Search,
  UserRound,
  Users,
  Volume2,
  type LucideIcon,
} from 'lucide-react';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { AVATAR_IDS, avatarUrl } from '@/components/mtg/avatars';
import { Button, Dialog, Segmented, Spinner, Tooltip } from '@/components/ui/primitives';
import { BOARD_KINDS } from '@/features/game/model';
import { KindIcon } from '@/features/game/PlayerMenu';
import { useTableSurfaces, type TableSurface } from '@/features/game/table-backgrounds';
import { customTableId, removePicture, useCustomImages } from '@/state/customImages';
import { AddPictureTile, DeleteMenu } from './PictureUpload';
import { Group, Row, SettingsSearch, SwitchRow } from '@/components/ui/settings';
import { useSearchMatch } from '@/components/ui/settingsSearch';
import { useApp } from '@/state/app';
import {
  PLAYER_COLORS,
  PREFERENCE_DEFAULTS,
  usePrefs,
  type CardSize,
  type Prefs,
  type SoundGroups,
  type TableBackground,
} from '@/state/prefs';
import type { ProfanityLevel } from '@/state/profanity';
import { defaultGamePrefs, pushPreferencesToServer, type StopStep, type StopTurn } from '@/state/session';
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

type ClientKey = keyof typeof PREFERENCE_DEFAULTS;

type Section = 'game' | 'phases' | 'hotkeys' | 'avatar' | 'display' | 'sound' | 'chat';

/** each section: its name, a line on it, and the settings it holds (what its Reset puts back) */
const SECTIONS: {
  id: Section;
  label: string;
  icon: LucideIcon;
  about: string;
  server?: (keyof ServerPrefs)[];
  client?: ClientKey[];
}[] = [
  {
    id: 'game',
    label: 'Game',
    icon: Gamepad2,
    about: 'How the game asks you things, and what it does for you.',
    server: [
      'allowRequestShowHandCards',
      'confirmEmptyManaPool',
      'askMoveToGraveOrder',
      'autoTargetLevel',
      'autoOrderTrigger',
      'useSameSettingsForReplacementEffects',
    ],
  },
  {
    id: 'phases',
    label: 'Phases & priority',
    icon: ListChecks,
    about: 'Where the game stops for you, and when it passes for you.',
    server: [
      'yourTurn',
      'opponentTurn',
      'stopOnDeclareAttackers',
      'stopOnDeclareBlockersWithAnyPermanents',
      'stopOnDeclareBlockersWithZeroPermanents',
      'stopOnStackNewObjects',
      'stopOnAllMainPhases',
      'stopOnAllEndPhases',
      'passPriorityCast',
      'passPriorityActivation',
    ],
  },
  {
    id: 'hotkeys',
    label: 'Hotkeys',
    icon: Keyboard,
    about: 'Click a key, then press the new one. Esc keeps the old key; Backspace removes it.',
    client: ['hotkeys', 'hotkeysAlt'],
  },
  {
    id: 'avatar',
    label: 'Avatar & table',
    icon: UserRound,
    about: 'How other players see you, and the table you play on.',
    client: ['tableBackground'],
  },
  {
    id: 'display',
    label: 'Display',
    icon: Monitor,
    about: 'Sizes, cards and motion.',
    client: [
      'uiScale',
      'battlefieldCardSize',
      'hiddenOnBoards',
      'handScroll',
      'hoverDelayMs',
      'reducedMotion',
    ],
  },
  {
    id: 'sound',
    label: 'Sound',
    icon: Volume2,
    about: 'What plays, and how loud.',
    client: ['sounds', 'soundVolume'],
  },
  {
    id: 'chat',
    label: 'Chat & logs',
    icon: MessageSquareText,
    about: 'How chat looks to you, and what gets saved.',
    client: ['profanityFilter', 'gameLogAutoSave', 'draftLogAutoSave', 'draftLimitedAutoSave'],
  },
];

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** hotkeys are kept as changes over the defaults: compare what they come to */
const clientValue = (prefs: Prefs, key: ClientKey): unknown =>
  key === 'hotkeys'
    ? { ...DEFAULT_HOTKEYS, ...prefs.hotkeys }
    : key === 'hotkeysAlt'
      ? { ...DEFAULT_ALT_HOTKEYS, ...prefs.hotkeysAlt }
      : prefs[key];

export function PreferencesDialog() {
  const open = usePreferencesDialog((s) => s.open);
  return open ? <PreferencesBody /> : null;
}

/** what the dialog's settings read and write */
interface Edit {
  server: ServerPrefs | null;
  defaults: ServerPrefs | null;
  setS: <K extends keyof ServerPrefs>(key: K, value: ServerPrefs[K]) => void;
  setC: <K extends ClientKey | 'myColor'>(key: K, value: Prefs[K]) => void;
  /** whether a server setting differs from its default */
  changedS: (key: keyof ServerPrefs) => boolean;
  /** whether a client setting differs from its default */
  changedC: (key: ClientKey) => boolean;
}

/** the server hears of changes a moment after the last one (one Preferences dialog at a time) */
let pushTimer: ReturnType<typeof setTimeout> | null = null;

function PreferencesBody() {
  const [section, setSection] = useState<Section>('game');
  const [query, setQuery] = useState('');
  const [defaults, setDefaults] = useState<ServerPrefs | null>(null);
  const userData = usePrefs((s) => s.userData);
  const prefs = usePrefs();
  const searchBox = useRef<HTMLInputElement>(null);
  const main = useRef<HTMLDivElement>(null);
  const [counts, setCounts] = useState<Partial<Record<Section, number>>>({});

  useEffect(() => {
    let live = true;
    void defaultGamePrefs().then((p) => live && setDefaults(p as ServerPrefs));
    return () => {
      live = false;
    };
  }, []);

  // the server hears of the last changes when the dialog closes, if it hasn't yet
  useEffect(
    () => () => {
      if (pushTimer === null) return;
      clearTimeout(pushTimer);
      pushPreferencesToServer().catch(reportError);
    },
    [],
  );

  // "/" finds a setting; Esc in the search box clears it before it closes the dialog
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const box = searchBox.current;
      if (!box) return;
      if (e.key === 'Escape' && document.activeElement === box && box.value) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setQuery('');
      } else if (
        e.key === '/' &&
        !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
      ) {
        e.preventDefault();
        box.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const searching = query.trim() !== '';
  // how many rows each section shows for the search (read from what's on screen)
  useLayoutEffect(() => {
    if (!searching || !main.current) return setCounts({});
    const next: Partial<Record<Section, number>> = {};
    for (const s of SECTIONS)
      next[s.id] = main.current.querySelectorAll(`[data-section="${s.id}"] [data-row]`).length;
    setCounts(next);
  }, [query, searching, defaults]);

  const server = defaults ? ({ ...defaults, ...(userData ?? {}) } as ServerPrefs) : null;
  const edit: Edit = {
    server,
    defaults,
    setS: (key, value) => {
      const p = usePrefs.getState();
      p.set('userData', { ...(p.userData ?? {}), [key]: value });
      if (pushTimer !== null) clearTimeout(pushTimer);
      pushTimer = setTimeout(() => {
        pushTimer = null;
        pushPreferencesToServer().catch(reportError);
      }, 400);
    },
    setC: (key, value) => usePrefs.getState().set(key, value),
    changedS: (key) => !!server && !!defaults && !same(server[key], defaults[key]),
    changedC: (key) => !same(clientValue(prefs, key), PREFERENCE_DEFAULTS[key]),
  };

  const changedIn = (id: Section) => {
    const s = SECTIONS.find((x) => x.id === id)!;
    return (s.server ?? []).some(edit.changedS) || (s.client ?? []).some(edit.changedC);
  };
  const shown = searching
    ? (SECTIONS.find((s) => counts[s.id]) ?? SECTIONS[0]!)
    : SECTIONS.find((s) => s.id === section)!;
  const reset = () => {
    for (const key of shown.server ?? []) if (edit.changedS(key)) edit.setS(key, defaults![key]);
    for (const key of shown.client ?? [])
      if (edit.changedC(key)) edit.setC(key, PREFERENCE_DEFAULTS[key] as never);
  };

  /** the avatar is kept and sent at once (PreferencesDialog's avatar click) */
  const chooseAvatar = (id: number) => {
    const p = usePrefs.getState();
    p.set('userData', { ...(p.userData ?? {}), avatarId: id });
    pushPreferencesToServer().catch(reportError);
  };

  const body = (id: Section) =>
    !server && (id === 'game' || id === 'phases' || id === 'avatar') ? (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    ) : id === 'game' ? (
      <GameSection edit={edit} />
    ) : id === 'phases' ? (
      <PhasesSection edit={edit} />
    ) : id === 'hotkeys' ? (
      <HotkeysSection prefs={prefs} edit={edit} />
    ) : id === 'avatar' ? (
      <AvatarSection selected={server!.avatarId} onChoose={chooseAvatar} prefs={prefs} edit={edit} />
    ) : id === 'display' ? (
      <DisplaySection prefs={prefs} edit={edit} />
    ) : id === 'sound' ? (
      <SoundSection prefs={prefs} edit={edit} />
    ) : (
      <ChatSection prefs={prefs} edit={edit} />
    );

  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? undefined : closePreferences())}
      title="Preferences"
      width="2xl"
      bare
      footer={
        <div className="grid w-full grid-cols-2 gap-3 [&>*]:w-full">
          <Button
            variant="secondary"
            disabled={!changedIn(shown.id)}
            disabledReason={`${shown.label} is already at its defaults`}
            onClick={reset}
          >
            Reset {shown.label} to defaults
          </Button>
          <Button variant="primary" onClick={closePreferences}>
            Done
          </Button>
        </div>
      }
    >
      <div className="grid h-[min(40rem,72vh)] min-h-0 grid-cols-[14.5rem_minmax(0,1fr)]">
        <nav
          aria-label="Preference sections"
          className="flex min-h-0 flex-col gap-0.5 border-r border-line bg-bg-1 px-3 py-3.5"
        >
          <label
            className={clsx(
              'mb-2.5 flex h-[34px] items-center gap-2 rounded-lg bg-bg-0 px-2.5 text-fg-muted shadow-[inset_0_0_0_1px_var(--color-line-strong)]',
              'focus-within:shadow-[inset_0_0_0_1px_var(--color-accent)]',
            )}
          >
            <Search className="size-4 shrink-0" />
            <input
              ref={searchBox}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search settings"
              aria-label="Search settings"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-fg outline-none placeholder:text-fg-muted"
            />
            <kbd className="rounded-[4px] px-1 text-[11px] font-medium shadow-[inset_0_0_0_1px_var(--color-line-strong)]">
              {query ? 'Esc' : '/'}
            </kbd>
          </label>
          {SECTIONS.map((s) => {
            const on = s.id === shown.id;
            const none = searching && !counts[s.id];
            return (
              <button
                key={s.id}
                type="button"
                aria-current={on ? 'page' : undefined}
                onClick={() => {
                  setSection(s.id);
                  if (searching)
                    main.current
                      ?.querySelector(`[data-section="${s.id}"]`)
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className={clsx(
                  'relative flex h-[34px] shrink-0 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-left text-sm transition-colors',
                  on && !searching ? 'bg-bg-3 text-fg' : 'text-fg-2 hover:bg-bg-2',
                  none && 'opacity-35',
                )}
              >
                {on && !searching ? (
                  <span className="absolute top-1/2 left-0 h-4 w-[3px] -translate-y-1/2 rounded-full bg-accent" />
                ) : null}
                <s.icon className="size-4 shrink-0" />
                <span className="min-w-0 flex-1 truncate">{s.label}</span>
                {searching ? (
                  counts[s.id] ? (
                    <span className="tabular text-xs text-fg-muted">{counts[s.id]}</span>
                  ) : null
                ) : changedIn(s.id) ? (
                  <span aria-label="changed from the default" className="size-1.5 rounded-full bg-accent" />
                ) : null}
              </button>
            );
          })}
        </nav>
        <div
          ref={main}
          className="min-h-0 overflow-y-auto [mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)] px-8 pb-12"
        >
          <SettingsSearch query={query}>
            {(searching ? SECTIONS : [shown]).map((s) => (
              <section
                key={s.id}
                data-section={s.id}
                className={clsx('scroll-mt-2', searching && 'not-has-[[data-row]]:hidden')}
              >
                <h2 className="mt-5 text-lg font-semibold text-fg">{s.label}</h2>
                {searching ? null : <p className="mt-0.5 mb-1 text-[13px] text-fg-muted">{s.about}</p>}
                {body(s.id)}
              </section>
            ))}
            {searching && Object.values(counts).every((n) => !n) ? (
              <p className="py-16 text-center text-sm text-fg-muted">No setting matches “{query.trim()}”.</p>
            ) : null}
          </SettingsSearch>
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

/** something other than a row that a search can still find (a grid of pictures or check boxes) */
function Findable({ search, children }: { search: string; children: ReactNode }) {
  const matches = useSearchMatch();
  return matches(search) ? <div data-row="">{children}</div> : null;
}

/* ------------------------------------------------------------------ sections */

const TARGET_LEVELS = [
  { value: '0', label: 'Off' },
  { value: '1', label: 'Most' },
  { value: '2', label: 'All' },
] as const;

/** a server setting's switch */
function ServerSwitch({
  edit,
  k,
  label,
  hint,
}: {
  edit: Edit;
  k: keyof ServerPrefs;
  label: string;
  hint: string;
}) {
  return (
    <SwitchRow
      label={label}
      hint={hint}
      checked={edit.server![k] as boolean}
      onChange={(v) => edit.setS(k, v)}
      changed={edit.changedS(k)}
    />
  );
}

function GameSection({ edit }: { edit: Edit }) {
  const level = String(edit.server!.autoTargetLevel) as '0' | '1' | '2';
  return (
    <>
      <Group>
        <ServerSwitch
          edit={edit}
          k="allowRequestShowHandCards"
          label="Allow requests to see your hand"
          hint="Players and spectators can ask to see it; you decide each time."
        />
        <ServerSwitch
          edit={edit}
          k="confirmEmptyManaPool"
          label="Confirm passing with mana in your pool"
          hint="Asks before you pass on an empty stack with mana in your pool."
        />
        <ServerSwitch
          edit={edit}
          k="askMoveToGraveOrder"
          label="Choose the order cards go to your graveyard"
          hint="When several cards go there at once, you set their order."
        />
        <Row
          label="Auto-choose targets"
          hint="Picks a lone target for you; Most still asks for harmful ones."
          changed={edit.changedS('autoTargetLevel')}
          control={
            <Segmented<'0' | '1' | '2'>
              value={level}
              onChange={(v) => edit.setS('autoTargetLevel', Number(v))}
              options={TARGET_LEVELS.map((t) => ({ value: t.value, label: t.label }))}
            />
          }
        />
      </Group>
      <Group title="Triggers and replacement effects">
        <ServerSwitch
          edit={edit}
          k="autoOrderTrigger"
          label="Auto-order identical triggers"
          hint="Same-text triggers go on the stack in the default order."
        />
        <ServerSwitch
          edit={edit}
          k="useSameSettingsForReplacementEffects"
          label="Same replacement-effect choice for cards with the same name"
          hint="A choice set for one card applies to all cards with its name."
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

function PhasesSection({ edit }: { edit: Edit }) {
  const prefs = edit.server!;
  const toggle = (turn: StopTurn, step: StopStep) =>
    edit.setS(turn, { ...prefs[turn], [step]: !prefs[turn][step] });
  return (
    <>
      <Group title="Stop at these steps, if you have something to play">
        <Findable search={`stop at steps ${STEPS.map((s) => s.label).join(' ')} your turn opponents’ turns`}>
          <div className="grid grid-cols-[1fr_7.5rem_7.5rem] items-center py-2 text-xs font-medium text-fg-muted">
            <span>Step</span>
            {(['yourTurn', 'opponentTurn'] as const).map((turn) => (
              <span key={turn} className="flex items-center justify-center gap-1.5">
                {turn === 'yourTurn' ? 'Your turn' : 'Opponents’ turns'}
                {edit.changedS(turn) ? (
                  <span aria-label="changed from the default" className="size-1.5 rounded-full bg-accent" />
                ) : null}
              </span>
            ))}
          </div>
          {STEPS.map((s) => (
            <div
              key={s.key}
              className="grid grid-cols-[1fr_7.5rem_7.5rem] items-center border-t border-line py-1.5 text-sm text-fg"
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
        </Findable>
      </Group>
      <Group title="Skips, when you have nothing to play">
        <ServerSwitch
          edit={edit}
          k="stopOnDeclareAttackers"
          label="Stop skipping at declare attackers"
          hint="When you have a creature that can attack this turn."
        />
        <ServerSwitch
          edit={edit}
          k="stopOnDeclareBlockersWithAnyPermanents"
          label="Stop skipping when attacked, if you can block"
          hint="At declare blockers, if one of your creatures can block."
        />
        <ServerSwitch
          edit={edit}
          k="stopOnDeclareBlockersWithZeroPermanents"
          label="Stop skipping when attacked, even with no blockers"
          hint="Also when none can block, if you have something to play."
        />
        <ServerSwitch
          edit={edit}
          k="stopOnStackNewObjects"
          label="Skip to stack resolved (F10) stops on new objects"
          hint="On: when something joins the stack. Off: when it’s empty."
        />
        <ServerSwitch
          edit={edit}
          k="stopOnAllMainPhases"
          label="Skip to main step (F7) stops on every main step"
          hint="On: every player’s main steps. Off: only yours."
        />
        <ServerSwitch
          edit={edit}
          k="stopOnAllEndPhases"
          label="Skip to end step (F5) stops on every end step"
          hint="On: every player’s end step. Off: only opponents’."
        />
      </Group>
      <Group title="Priority">
        <ServerSwitch
          edit={edit}
          k="passPriorityCast"
          label="Pass priority after casting a spell"
          hint="Passed for you once your spell is on the stack."
        />
        <ServerSwitch
          edit={edit}
          k="passPriorityActivation"
          label="Pass priority after activating an ability"
          hint="Passed for you once your ability is on the stack."
        />
      </Group>
    </>
  );
}

function AvatarSection({
  selected,
  onChoose,
  prefs,
  edit,
}: {
  selected: number;
  onChoose: (id: number) => void;
  prefs: Prefs;
  edit: Edit;
}) {
  const pictures = useCustomImages((s) => s.avatar);
  const own = prefs.customAvatar;
  const setOwn = (id: string | null) => usePrefs.getState().set('customAvatar', id);
  return (
    <>
      <Group title="Avatar">
        <Findable search="avatar picture">
          <div
            role="radiogroup"
            aria-label="Avatar"
            className="grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-3 py-3"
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
        </Findable>
      </Group>
      <TableSection prefs={prefs} edit={edit} />
    </>
  );
}

/**
 * The table surfaces as tiles to pick from, then your own pictures (any number, only you see them) and a tile to add
 * one. Right-click one of your pictures to delete it; the built-in surfaces stay.
 */
function TableSection({ prefs, edit }: { prefs: Prefs; edit: Edit }) {
  const surfaces = useTableSurfaces();
  const set = (id: TableBackground) => edit.setC('tableBackground', id);
  const remove = (id: TableBackground) => {
    if (prefs.tableBackground === id) set('walnut');
    return removePicture('table', id.slice('custom:'.length));
  };
  return (
    <Group title="Table">
      <Findable search="table background surface picture">
        <div role="radiogroup" aria-label="Table" className="grid grid-cols-4 gap-3 py-3">
          {surfaces.map((t) => (
            <DeleteMenu key={t.id} onDelete={t.id.startsWith('custom:') ? () => remove(t.id) : undefined}>
              <TableTile surface={t} selected={t.id === prefs.tableBackground} onSelect={() => set(t.id)} />
            </DeleteMenu>
          ))}
          <AddPictureTile
            kind="table"
            onAdded={(id) => set(customTableId(id))}
            shape="aspect-[16/10] rounded-md"
            label="Add picture"
          />
        </div>
      </Findable>
    </Group>
  );
}

const SCALES = ['0.9', '1', '1.1', '1.25'] as const;
const CARD_SIZES: { value: CardSize; label: string }[] = [
  { value: 'sm', label: 'Small' },
  { value: 'md', label: 'Medium' },
  { value: 'lg', label: 'Large' },
];

function DisplaySection({ prefs, edit }: { prefs: Prefs; edit: Edit }) {
  const scale = (SCALES.find((s) => Number(s) === prefs.uiScale) ?? '1') as (typeof SCALES)[number];
  return (
    <Group>
      <Row
        label="Interface size"
        hint="Text and controls throughout the app."
        changed={edit.changedC('uiScale')}
        control={
          <Segmented
            value={scale}
            onChange={(v) => edit.setC('uiScale', Number(v))}
            options={SCALES.map((s) => ({ value: s, label: `${Math.round(Number(s) * 100)}%` }))}
          />
        }
      />
      <Row
        label="Battlefield card size"
        hint="How big permanents are on the table."
        changed={edit.changedC('battlefieldCardSize')}
        control={
          <Segmented
            value={prefs.battlefieldCardSize}
            onChange={(v) => edit.setC('battlefieldCardSize', v)}
            options={CARD_SIZES}
          />
        }
      />
      <Row
        label="Hide on every board"
        hint="Kinds of permanent left off every battlefield; a +N tile stands for them. Right-click a player to show them on their board."
        search="Hide on every board lands creatures artifacts enchantments planeswalkers battles tokens"
        changed={edit.changedC('hiddenOnBoards')}
        control={
          <div role="group" aria-label="Hide on every board" className="flex gap-1">
            {BOARD_KINDS.map(({ kind, label }) => {
              const on = prefs.hiddenOnBoards.includes(kind);
              return (
                <Tooltip key={kind} content={on ? `${label}: hidden` : label}>
                  <button
                    type="button"
                    aria-pressed={on}
                    aria-label={label}
                    onClick={() =>
                      edit.setC(
                        'hiddenOnBoards',
                        BOARD_KINDS.map((k) => k.kind).filter((k) =>
                          k === kind ? !on : prefs.hiddenOnBoards.includes(k),
                        ),
                      )
                    }
                    className={clsx(
                      'grid size-9 cursor-pointer place-items-center rounded-md transition-colors [&>svg]:size-4',
                      on
                        ? 'bg-accent/15 text-accent shadow-[inset_0_0_0_1px_rgb(226_179_86/0.6)]'
                        : 'bg-bg-3 text-fg-2 shadow-[inset_0_0_0_1px_var(--color-line)] hover:bg-bg-4 hover:text-fg',
                    )}
                  >
                    <KindIcon kind={kind} />
                  </button>
                </Tooltip>
              );
            })}
          </div>
        }
      />
      <SwitchRow
        label="Scroll a full hand"
        hint="A hand too wide to fit wraps into rows you scroll."
        checked={prefs.handScroll}
        onChange={(v) => edit.setC('handScroll', v)}
        changed={edit.changedC('handScroll')}
      />
      <Row
        label="Card preview delay"
        hint="How long you point at a card before its preview opens."
        changed={edit.changedC('hoverDelayMs')}
        control={
          <Slider
            label="Card preview delay"
            value={prefs.hoverDelayMs}
            min={0}
            max={1500}
            step={50}
            onChange={(v) => edit.setC('hoverDelayMs', v)}
            text={`${prefs.hoverDelayMs} ms`}
          />
        }
      />
      <SwitchRow
        label="Reduce motion"
        hint="Fewer animations: cards and dialogs appear without moving."
        checked={prefs.reducedMotion}
        onChange={(v) => edit.setC('reducedMotion', v)}
        changed={edit.changedC('reducedMotion')}
      />
    </Group>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
  text,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  text: string;
}) {
  return (
    <span className="flex items-center gap-3">
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
        className="w-40 accent-[var(--color-accent)]"
      />
      <span className="tabular w-14 text-right text-sm text-fg-2">{text}</span>
    </span>
  );
}

/** Every keyboard shortcut, by where it works: two keys per action; a key taken by another action there leaves it. */
function HotkeysSection({ prefs, edit }: { prefs: Prefs; edit: Edit }) {
  const all: HotkeySet = {
    first: { ...DEFAULT_HOTKEYS, ...prefs.hotkeys },
    second: { ...DEFAULT_ALT_HOTKEYS, ...prefs.hotkeysAlt },
  };
  const save = (next: HotkeySet) => {
    edit.setC('hotkeys', next.first);
    edit.setC('hotkeysAlt', next.second);
  };
  return (
    <>
      {(Object.keys(SCOPE_LABELS) as HotkeyScope[]).map((scope) => (
        <Group key={scope} title={SCOPE_LABELS[scope]}>
          {HOTKEY_LABELS.filter((h) => h.scope === scope).map(({ id, label }) => (
            <Row
              key={id}
              label={label}
              changed={
                !same(all.first[id], DEFAULT_HOTKEYS[id]) || !same(all.second[id], DEFAULT_ALT_HOTKEYS[id])
              }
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
    </>
  );
}

/** the old Sounds tab: its four groups, plus how loud */
const SOUND_GROUPS: { key: keyof SoundGroups; label: string; hint: string }[] = [
  {
    key: 'game',
    label: 'Game sounds',
    hint: 'Attacks, blocks, permanents coming and going, wins and losses.',
  },
  { key: 'skip', label: 'Skip button sounds', hint: 'Passing with the skip buttons or their keys.' },
  { key: 'draft', label: 'Draft sounds', hint: 'Picks, new boosters and the countdown while drafting.' },
  {
    key: 'other',
    label: 'Other sounds',
    hint: 'Players joining or leaving, starts, whispers and decks submitted.',
  },
];

function SoundSection({ prefs, edit }: { prefs: Prefs; edit: Edit }) {
  return (
    <Group>
      {SOUND_GROUPS.map((g) => (
        <SwitchRow
          key={g.key}
          label={g.label}
          hint={g.hint}
          checked={prefs.sounds[g.key]}
          onChange={(v) => edit.setC('sounds', { ...prefs.sounds, [g.key]: v })}
          changed={prefs.sounds[g.key] !== PREFERENCE_DEFAULTS.sounds[g.key]}
        />
      ))}
      <Row
        label="Volume"
        hint="How loud every sound plays."
        changed={edit.changedC('soundVolume')}
        control={
          <Slider
            label="Volume"
            value={prefs.soundVolume}
            min={0}
            max={1}
            step={0.05}
            onChange={(v) => edit.setC('soundVolume', v)}
            text={`${Math.round(prefs.soundVolume * 100)}%`}
          />
        }
      />
    </Group>
  );
}

const PROFANITY: { value: ProfanityLevel; label: string }[] = [
  { value: '0', label: 'Off' },
  { value: '1', label: 'On' },
  { value: '2', label: 'Strict' },
];

function ChatSection({ prefs, edit }: { prefs: Prefs; edit: Edit }) {
  const logs = [
    ['gameLogAutoSave', 'Save game logs', 'Each game’s log, when the game ends.'],
    ['draftLogAutoSave', 'Save draft logs', 'Every pick of each draft.'],
    [
      'draftLimitedAutoSave',
      'Save limited decks on submit',
      'A .dck of each deck you submit after a draft or sealed.',
    ],
  ] as const;
  return (
    <>
      <Group title="Chat">
        <Row
          label="Your colour"
          hint="Your name in chat and the log, and your player badge."
          control={
            <div role="radiogroup" aria-label="Your colour" className="flex flex-wrap justify-end gap-1.5">
              {PLAYER_COLORS.map((c) => (
                <Tooltip key={c.value} content={c.label}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={prefs.myColor === c.value}
                    aria-label={c.label}
                    onClick={() => edit.setC('myColor', c.value)}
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
          hint="Hides chat messages with swearing; whisper yourself “profanity 0”, 1 or 2 too."
          changed={edit.changedC('profanityFilter')}
          control={
            <Segmented
              value={prefs.profanityFilter}
              onChange={(v) => edit.setC('profanityFilter', v)}
              options={PROFANITY}
            />
          }
        />
      </Group>
      <Group title="Saved to the gamelogs folder">
        {logs.map(([key, label, hint]) => (
          <SwitchRow
            key={key}
            label={label}
            hint={hint}
            checked={prefs[key]}
            onChange={(v) => edit.setC(key, v)}
            changed={edit.changedC(key)}
          />
        ))}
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
        <SelectedMark />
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
        {selected ? <SelectedMark /> : null}
      </span>
      <span className={clsx('text-xs', selected ? 'text-fg' : 'text-fg-2')}>{surface.label}</span>
    </button>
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

/** the chosen picture's mark, in its corner */
function SelectedMark() {
  return (
    <span className="absolute right-1 bottom-1 grid size-5 place-items-center rounded-full bg-accent text-on-accent shadow-pop">
      <Check className="size-3.5" strokeWidth={3} />
    </span>
  );
}
