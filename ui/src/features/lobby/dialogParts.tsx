/**
 * The pieces the New table and New tournament dialogs share: the header's name and password, the two columns (the
 * settings, and the table as the lobby will show it), the seats as cards, the match's dropdowns, the "Who may join"
 * and "House rules" folds (CustomOptionsDialog, docs/spec/client-behavior.md §3.3) and the saved-profiles menu
 * (§3.4).
 */
import clsx from 'clsx';
import { Bot, ChevronDown, Pencil, Plus, User, UserPlus } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { PlayerAvatar } from '@/components/mtg/PlayerAvatar';
import { DropdownItem, DropdownLabel, DropdownMenu, DropdownSeparator } from '@/components/ui/menu';
import { Button, Input, Segmented, Select } from '@/components/ui/primitives';
import { FieldRow, LabeledSelect, Row, Stepper, SwitchRow } from '@/components/ui/settings';
import { DeckPicker } from '@/features/decks/DeckPicker';
import {
  BUFFER_TIMES,
  DEFAULT_TABLE,
  MULLIGANS,
  SKILL_LEVELS,
  TIME_LIMITS,
  type CustomOptions,
  type TableProfile,
} from './tableSettings';
import type { JoinFields, MatchValues } from './summaries';

/* ------------------------------------------------------------------ header */

/** the dialog's title: what it makes, then its name, typed over in place */
export function NameTitle({
  kind,
  value,
  onChange,
}: {
  kind: string;
  value: string;
  onChange: (name: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="shrink-0 text-xs font-semibold tracking-[0.12em] text-fg-muted uppercase">{kind}</span>
      <input
        ref={input}
        aria-label="Name"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        className="[field-sizing:content] max-w-[28rem] min-w-16 truncate rounded-sm border-b border-dashed border-transparent bg-transparent py-0.5 text-xl font-semibold text-fg outline-none hover:border-line-strong focus:border-accent"
      />
      <button
        type="button"
        aria-label="Rename"
        onClick={() => input.current?.select()}
        className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-fg-2 hover:bg-white/[0.05] hover:text-fg"
      >
        <Pencil className="size-[18px]" />
      </button>
    </span>
  );
}

/** "Password": a button until one is typed (it opens into the box); a table with one is joined with it */
export function PasswordButton({ value, onChange }: { value: string; onChange: (password: string) => void }) {
  const [editing, setEditing] = useState(false);
  if (!editing && !value)
    return (
      <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
        Password
      </Button>
    );
  return (
    <Input
      autoFocus={editing}
      aria-label="Password"
      placeholder="Password"
      autoComplete="off"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => setEditing(false)}
      className="h-8 w-44"
    />
  );
}

/* ------------------------------------------------------------------ layout */

/** the settings on the left (they scroll), the table as the lobby will show it on the right */
export function DialogColumns({ children, side }: { children: ReactNode; side: ReactNode }) {
  return (
    <div className="grid h-[min(46rem,74vh)] grid-cols-[minmax(0,1fr)_18.75rem]">
      <div className="min-h-0 overflow-y-auto px-7 pb-6">{children}</div>
      <aside className="flex min-h-0 flex-col gap-3.5 overflow-y-auto border-l border-line bg-linear-to-b from-bg-2 to-bg-1 p-5">
        {side}
      </aside>
    </div>
  );
}

/** the footer's two halves: the saved profiles, and Create */
export function DialogFooter({ profiles, create }: { profiles: ReactNode; create: ReactNode }) {
  return (
    <div className="grid w-full grid-cols-2 gap-3 [&>*]:w-full">
      {profiles}
      {create}
    </div>
  );
}

/** a seat in the lobby card: you, an AI, or open */
export type Pip = 'you' | 'ai' | 'open';

/** what the lobby will show for this table or tournament: its name and kind, its seats, and the rest in short */
export function LobbyPreview({
  icon,
  name,
  locked,
  kind,
  seats,
  chips,
  facts,
  username,
  notes,
}: {
  icon: ReactNode;
  name: string;
  locked: boolean;
  kind: string;
  seats: Pip[];
  chips?: string[];
  facts: [string, string][];
  username: string;
  notes?: ReactNode;
}) {
  return (
    <>
      <h4 className="text-[11px] font-semibold tracking-[0.14em] text-fg-muted uppercase">
        In the lobby it reads
      </h4>
      <div className="flex flex-col gap-2.5 rounded-xl bg-bg-0 p-3.5 shadow-[inset_0_0_0_1px_var(--color-line-strong)]">
        <div className="flex items-start gap-2">
          <span className="mt-0.5 shrink-0 text-accent [&>svg]:size-4">{icon}</span>
          <span className="min-w-0 flex-1 text-[15px] leading-snug font-semibold break-words text-fg">
            {name || 'Untitled'}
          </span>
          <span
            className={clsx(
              'shrink-0 rounded-[5px] px-1.5 py-0.5 text-[10.5px] font-bold tracking-wide',
              locked ? 'bg-warning/15 text-warning' : 'bg-info/15 text-info',
            )}
          >
            {locked ? 'PASSWORD' : 'OPEN'}
          </span>
        </div>
        <span className="text-[12.5px] text-fg-muted">{kind}</span>
        <div className="flex flex-wrap gap-1.5">
          {seats.map((pip, i) =>
            pip === 'you' ? (
              <PlayerAvatar
                key={i}
                name={username}
                isMe
                className="size-[26px]"
                fallback={
                  <span className="grid size-[26px] place-items-center rounded-full bg-accent text-[11px] font-bold text-on-accent">
                    {username.slice(0, 1).toUpperCase() || <User className="size-3" />}
                  </span>
                }
              />
            ) : (
              <span
                key={i}
                className={clsx(
                  'grid size-[26px] place-items-center rounded-full text-[10px] font-bold',
                  pip === 'ai'
                    ? 'bg-info/20 text-info'
                    : 'text-fg-muted shadow-[inset_0_0_0_1.5px_var(--color-line-strong)]',
                )}
              >
                {pip === 'ai' ? 'AI' : <Plus className="size-3" />}
              </span>
            ),
          )}
        </div>
        {chips?.length ? (
          <div className="flex flex-wrap gap-1.5">
            {chips.map((chip, i) => (
              <span
                key={i}
                className="rounded-md bg-bg-2 px-2 py-0.5 text-xs font-semibold text-fg shadow-[inset_0_0_0_1px_var(--color-line)]"
              >
                {chip}
              </span>
            ))}
          </div>
        ) : null}
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-[12.5px]">
          {facts.map(([term, value]) => (
            <div key={term} className="contents">
              <dt className="text-fg-muted">{term}</dt>
              <dd className="text-fg">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {notes ? <p className="text-xs leading-relaxed text-fg-muted">{notes}</p> : null}
    </>
  );
}

/* ------------------------------------------------------------------ seats */

/** the seats, three to a row */
export function SeatGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-3 gap-2.5">{children}</div>;
}

const SEAT_ICONS = { ai: Bot, open: UserPlus, you: User };

/**
 * A seat at the table as a card: who sits there (you, an AI, or open for a person to join), whether it's a person's
 * or an AI's, and an AI's skill and deck below.
 */
export function SeatCard({
  kind,
  name,
  detail,
  username,
  onKind,
  children,
}: {
  kind: 'you' | 'ai' | 'open';
  name: string;
  detail: ReactNode;
  username?: string;
  /** the person / AI switch (not on your own seat) */
  onKind?: (ai: boolean) => void;
  /** the seat's own settings, a line below */
  children?: ReactNode;
}) {
  const Icon = SEAT_ICONS[kind];
  const icon = (
    <span
      className={clsx(
        'grid size-8 shrink-0 place-items-center rounded-full',
        kind === 'you' && 'bg-accent/15 text-accent',
        kind === 'ai' && 'bg-info/15 text-info',
        kind === 'open' && 'text-fg-muted shadow-[inset_0_0_0_1.5px_var(--color-line-strong)]',
      )}
    >
      <Icon className="size-4" />
    </span>
  );
  return (
    <div className="flex min-w-0 flex-col gap-2.5 rounded-[11px] bg-bg-1 p-3 shadow-[inset_0_0_0_1px_var(--color-line)]">
      <div className="flex items-center gap-2.5">
        {kind === 'you' ? (
          <PlayerAvatar name={username ?? ''} isMe fallback={icon} className="size-8" />
        ) : (
          icon
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-fg">{name}</div>
          <div className="truncate text-xs text-fg-muted">{detail}</div>
        </div>
        {onKind ? (
          <Segmented<'person' | 'ai'>
            size="sm"
            value={kind === 'ai' ? 'ai' : 'person'}
            onChange={(v) => onKind(v === 'ai')}
            options={[
              { value: 'person', label: 'Person' },
              { value: 'ai', label: 'AI' },
            ]}
          />
        ) : null}
      </div>
      {children ? <div className="flex min-w-0 items-center gap-1.5">{children}</div> : null}
    </div>
  );
}

/** a dashed card that adds a seat */
export function AddSeatCard({ onAdd }: { onAdd: () => void }) {
  return (
    <button
      type="button"
      onClick={onAdd}
      className="flex min-h-[5.5rem] cursor-pointer items-center justify-center gap-2 rounded-[11px] border border-dashed border-line-strong text-sm text-fg-2 hover:bg-white/[0.02] hover:text-fg"
    >
      <Plus className="size-4" /> Add a seat
    </button>
  );
}

/** a small choice inside a seat card ("Skill 6"), its options in a menu */
export function SeatChip<T extends string | number>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <DropdownMenu
      align="start"
      trigger={
        <button
          type="button"
          aria-label={`${label}: ${current?.label ?? value}`}
          className="flex h-[34px] shrink-0 cursor-pointer items-center gap-1.5 rounded-[9px] bg-bg-0/60 pr-2 pl-3 text-[12.5px] text-fg-2 shadow-[inset_0_0_0_1px_var(--color-line)] hover:text-fg"
        >
          {label} <b className="font-semibold text-fg">{current?.label ?? value}</b>
          <ChevronDown className="size-3.5 text-fg-muted" />
        </button>
      }
    >
      {options.map((o) => (
        <DropdownItem key={String(o.value)} onSelect={() => onChange(o.value)}>
          {o.label}
        </DropdownItem>
      ))}
    </DropdownMenu>
  );
}

/** a deck picker that fills what is left of a seat card's line */
export function SeatDeck(props: Parameters<typeof DeckPicker>[0]) {
  return (
    <div className="flex min-w-0 flex-1">
      <DeckPicker {...props} />
    </div>
  );
}

/** the multiplayer options: who you can attack and how far your spells reach */
export function SegmentedField<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  /** `reason`: why a disabled option is, shown on its hover */
  options: { value: T; label: string; disabled?: boolean; reason?: ReactNode }[];
}) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="text-[12.5px] text-fg-muted">{label}</span>
      <Segmented value={value} onChange={onChange} options={options} />
    </div>
  );
}

/* ------------------------------------------------------------------ match */

const WINS = [1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: n === 1 ? '1 win' : `${n} wins` }));

/** First to, the clock and its buffer: three dropdowns side by side */
export function MatchFields({
  value: s,
  onChange,
  singleGame = false,
}: {
  value: MatchValues;
  onChange: (patch: Partial<MatchValues>) => void;
  /** a tournament's "One game, everyone": one game decides every match */
  singleGame?: boolean;
}) {
  return (
    <FieldRow>
      <LabeledSelect
        label="First to"
        value={String(singleGame ? 1 : s.winsNeeded)}
        onChange={(v) => onChange({ winsNeeded: Number(v) })}
        options={WINS}
        disabled={singleGame}
        disabledReason="One game, everyone: a single game decides each match"
        changed={!singleGame && s.winsNeeded !== DEFAULT_TABLE.winsNeeded}
      />
      <LabeledSelect
        label="Clock (each player)"
        value={s.timeLimit}
        onChange={(v) => onChange({ timeLimit: v })}
        options={TIME_LIMITS.map(([value, label]) => ({ value, label }))}
        changed={s.timeLimit !== DEFAULT_TABLE.timeLimit}
      />
      <LabeledSelect
        label="Buffer (per decision)"
        value={s.bufferTime}
        onChange={(v) => onChange({ bufferTime: v })}
        options={BUFFER_TIMES.map(([value, label]) => ({ value, label }))}
        changed={s.bufferTime !== DEFAULT_TABLE.bufferTime}
      />
    </FieldRow>
  );
}

/* ------------------------------------------------------------------ who may join */

/** "Who may join": the skill expected, spectators, rollbacks, rated; quit ratio and rating limits; EDH power level */
export function JoinRows({
  value: s,
  onChange,
}: {
  value: JoinFields;
  onChange: (patch: Partial<JoinFields>) => void;
}) {
  const d = DEFAULT_TABLE;
  return (
    <div className="divide-y divide-line">
      <Row
        label="Skill level"
        hint="How seriously the table means to play"
        changed={s.skill !== d.skill}
        control={
          <Segmented
            value={s.skill}
            onChange={(v) => onChange({ skill: v })}
            options={SKILL_LEVELS.map(([value, label]) => ({ value, label }))}
          />
        }
      />
      <SwitchRow
        label="Spectators"
        hint="Others can watch the games"
        checked={s.spectators}
        changed={s.spectators !== d.spectators}
        onChange={(v) => onChange({ spectators: v })}
      />
      <SwitchRow
        label="Rollbacks"
        hint="Players can ask to go back to an earlier turn"
        checked={s.rollback}
        changed={s.rollback !== d.rollback}
        onChange={(v) => onChange({ rollback: v })}
      />
      <SwitchRow
        label="Rated"
        hint="Results count toward the players' ratings"
        checked={s.rated}
        changed={s.rated !== d.rated}
        onChange={(v) => onChange({ rated: v })}
      />
      <Row
        label="Max quit ratio"
        hint="Players who quit more of their matches can't join"
        changed={s.quitRatio !== d.quitRatio}
        control={
          <Stepper
            ariaLabel="Max quit ratio"
            value={s.quitRatio}
            min={0}
            max={100}
            step={5}
            format={(v) => `${v}%`}
            changed={s.quitRatio !== d.quitRatio}
            onChange={(v) => onChange({ quitRatio: v })}
          />
        }
      />
      <Row
        label="Minimum rating"
        hint="Players rated lower can't join"
        changed={s.minimumRating !== d.minimumRating}
        control={
          <Stepper
            ariaLabel="Minimum rating"
            value={s.minimumRating}
            min={0}
            max={3000}
            step={10}
            changed={s.minimumRating !== d.minimumRating}
            onChange={(v) => onChange({ minimumRating: v })}
          />
        }
      />
      {s.edhPowerLevel !== undefined ? (
        <Row
          label="EDH power level"
          hint="Stronger decks can't join; 0 lets any deck in"
          changed={s.edhPowerLevel !== d.edhPowerLevel}
          control={
            <Stepper
              ariaLabel="EDH power level"
              value={s.edhPowerLevel}
              min={0}
              max={100}
              step={5}
              changed={s.edhPowerLevel !== d.edhPowerLevel}
              onChange={(v) => onChange({ edhPowerLevel: v })}
            />
          }
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ house rules */

/**
 * "House rules": mulligans, starting life and hand size, Planechase and the emblem cards. Life and hand size show the
 * game's own until changed; set back to it, they are the game's own again (no custom value is sent).
 */
export function HouseRows({
  value: s,
  onChange,
  start,
}: {
  value: CustomOptions;
  onChange: (patch: Partial<CustomOptions>) => void;
  /** the game's own starting life and hand size (formats.startingDefaults) */
  start: { life: number; hand: number };
}) {
  return (
    <div className="divide-y divide-line">
      <Row
        label="Mulligan"
        changed={s.mulliganType !== 'GAME_DEFAULT'}
        control={
          <Select
            value={s.mulliganType}
            onChange={(v) => onChange({ mulliganType: v })}
            options={MULLIGANS.map(([value, label]) => ({ value, label }))}
            ariaLabel="Mulligan"
            className="w-56"
          />
        }
      />
      <Row
        label="Free mulligans"
        changed={s.freeMulligans !== 0}
        control={
          <Stepper
            ariaLabel="Free mulligans"
            value={s.freeMulligans}
            min={0}
            max={5}
            changed={s.freeMulligans !== 0}
            onChange={(v) => onChange({ freeMulligans: v })}
          />
        }
      />
      <Row
        label="Starting life"
        changed={s.customLife}
        control={
          <Stepper
            ariaLabel="Starting life"
            value={s.customLife ? s.life : start.life}
            min={1}
            max={100}
            changed={s.customLife}
            onChange={(v) => onChange({ life: v, customLife: v !== start.life })}
          />
        }
      />
      <Row
        label="Starting hand size"
        changed={s.customHandSize}
        control={
          <Stepper
            ariaLabel="Starting hand size"
            value={s.customHandSize ? s.handSize : start.hand}
            min={0}
            max={20}
            changed={s.customHandSize}
            onChange={(v) => onChange({ handSize: v, customHandSize: v !== start.hand })}
          />
        }
      />
      <SwitchRow
        label="Planechase"
        checked={s.planechase}
        changed={s.planechase}
        onChange={(v) => onChange({ planechase: v })}
      />
      <SwitchRow
        label="Emblem cards (experimental)"
        checked={s.emblems}
        changed={s.emblems}
        onChange={(v) => onChange({ emblems: v })}
      />
      {s.emblems ? (
        <>
          <Row
            label="Per-player emblems"
            control={
              <div className="flex w-72">
                <DeckPicker
                  value={s.perPlayerEmblems}
                  onChange={(v) => onChange({ perPlayerEmblems: v })}
                  noneLabel="None"
                  ariaLabel="Per-player emblems"
                />
              </div>
            }
          />
          <Row
            label="Starting player's emblems"
            control={
              <div className="flex w-72">
                <DeckPicker
                  value={s.globalEmblems}
                  onChange={(v) => onChange({ globalEmblems: v })}
                  noneLabel="None"
                  ariaLabel="Starting player's emblems"
                />
              </div>
            }
          />
        </>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ profiles */

/** Save / Load: "last" (loaded on open, saved on create), profiles 1 and 2, and the defaults */
export function ProfilesMenu({
  saved,
  onLoad,
  onSave,
}: {
  saved: Partial<Record<TableProfile, unknown>>;
  onLoad: (profile: TableProfile | 'default') => void;
  onSave: (profile: '1' | '2') => void;
}) {
  return (
    <DropdownMenu
      align="start"
      side="top"
      trigger={
        <Button className="w-full">
          Profiles <ChevronDown className="size-4 text-fg-muted" />
        </Button>
      }
    >
      <DropdownLabel>Load</DropdownLabel>
      <DropdownItem onSelect={() => onLoad('last')}>Last used</DropdownItem>
      <DropdownItem
        disabled={!saved['1']}
        reason="Nothing saved as profile 1 yet"
        onSelect={() => onLoad('1')}
      >
        Profile 1
      </DropdownItem>
      <DropdownItem
        disabled={!saved['2']}
        reason="Nothing saved as profile 2 yet"
        onSelect={() => onLoad('2')}
      >
        Profile 2
      </DropdownItem>
      <DropdownItem onSelect={() => onLoad('default')}>Defaults</DropdownItem>
      <DropdownSeparator />
      <DropdownLabel>Save these settings</DropdownLabel>
      <DropdownItem onSelect={() => onSave('1')}>As profile 1</DropdownItem>
      <DropdownItem onSelect={() => onSave('2')}>As profile 2</DropdownItem>
    </DropdownMenu>
  );
}
