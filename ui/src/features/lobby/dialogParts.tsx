/**
 * The pieces the New table and New tournament dialogs share, laid out as Preferences is (SettingsLayout): the seat
 * rows, the match, "who may join" and custom options pages (CustomOptionsDialog, docs/spec/client-behavior.md §3.3),
 * the number boxes and the saved-profiles menu (§3.4).
 */
import clsx from 'clsx';
import { Bot, Save, User, UserPlus } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { PlayerAvatar } from '@/components/mtg/PlayerAvatar';
import { DropdownItem, DropdownLabel, DropdownMenu, DropdownSeparator } from '@/components/ui/menu';
import { Button, Input, Select, Switch, Tooltip } from '@/components/ui/primitives';
import { Group, Row, SwitchRow } from '@/components/ui/settings';
import { DeckPicker } from '@/features/decks/DeckPicker';
import {
  BUFFER_TIMES,
  clampInput,
  MULLIGANS,
  SKILL_LEVELS,
  TIME_LIMITS,
  type CustomOptions,
  type TableProfile,
  type TableSettings,
} from './tableSettings';

/** a row's control width: a choice, a name, a number alike, so a page's controls line up */
export const WIDE = 'w-64';
const NUMBER = `tabular ${WIDE}`;

/** a number box clamped to [min, max] as it's typed (the old spinners) */
export function NumberInput({
  value,
  min,
  max,
  onValue,
  className,
  ...props
}: Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'min' | 'max'> & {
  value: number;
  min: number;
  max: number;
  onValue: (v: number) => void;
}) {
  return (
    <Input
      type="number"
      min={min}
      max={max}
      value={value}
      onChange={(e) => onValue(clampInput(e.target.value, min, max))}
      className={clsx(NUMBER, className)}
      {...props}
    />
  );
}

const SEAT_ICONS = { you: User, ai: Bot, open: UserPlus };

/**
 * A seat at the table, a row of the Seats page: who (you, the AI, or open for a person to join) on the left, its
 * player type or your deck on the right, and an AI's skill and deck on a full-width line of their own below.
 */
export function Seat({
  kind,
  label,
  name,
  control,
  below,
}: {
  kind: keyof typeof SEAT_ICONS;
  label: string;
  name: string;
  control?: ReactNode;
  below?: ReactNode;
}) {
  const Icon = SEAT_ICONS[kind];
  const icon = (
    <span
      className={clsx(
        'flex size-8 shrink-0 items-center justify-center rounded-full',
        kind === 'you' && 'bg-accent/15 text-accent',
        kind === 'ai' && 'bg-info/15 text-info',
        kind === 'open' && 'text-fg-muted shadow-[inset_0_0_0_1px_var(--color-line-strong)]',
      )}
    >
      <Icon className="size-4" />
    </span>
  );
  return (
    <div className="flex flex-col gap-2.5 px-4 py-3">
      <div className="flex items-center gap-3">
        {kind === 'you' ? <PlayerAvatar name={name} isMe fallback={icon} className="size-8" /> : icon}
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm text-fg">{name}</div>
          <div className="truncate text-xs text-fg-muted">{label}</div>
        </div>
        <div className="flex shrink-0 items-center gap-2">{control}</div>
      </div>
      {below ? <div className="flex items-center gap-2">{below}</div> : null}
    </div>
  );
}

/** an AI seat's skill, 1–10 */
export function SkillInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <Tooltip content="AI skill (1–10)">
      <label className="flex shrink-0 items-center gap-2 text-xs text-fg-muted">
        Skill
        <NumberInput value={value} min={1} max={10} onValue={onChange} className="w-16" />
      </label>
    </Tooltip>
  );
}

/** a choice that fills a row's control */
export function RowSelect<T extends string>(props: ComponentProps<typeof Select<T>>) {
  return <Select {...props} className={clsx(WIDE, props.className)} />;
}

/** a custom number: its box (greyed at the game's default while off) and the switch that turns it on */
function OptionalNumber({
  label,
  on,
  onToggle,
  value,
  min,
  max,
  onValue,
}: {
  label: string;
  on: boolean;
  onToggle: (v: boolean) => void;
  value: number;
  min: number;
  max: number;
  onValue: (v: number) => void;
}) {
  return (
    <Row
      label={label}
      control={
        // the box and its switch take the width of one control
        <div className={clsx(WIDE, 'flex items-center gap-3')}>
          <NumberInput
            aria-label={`${label}, amount`}
            value={value}
            min={min}
            max={max}
            disabled={!on}
            onValue={onValue}
            className="min-w-0 flex-1"
          />
          <Switch checked={on} onChange={onToggle} ariaLabel={`Custom ${label.toLowerCase()}`} />
        </div>
      }
    />
  );
}

/** "Custom options": mulligans, starting life and hand size, Planechase and the emblem cards */
export function CustomOptionsPage({
  value: s,
  onChange,
}: {
  value: CustomOptions;
  onChange: (patch: Partial<CustomOptions>) => void;
}) {
  const set = <K extends keyof CustomOptions>(key: K, value: CustomOptions[K]) =>
    onChange({ [key]: value } as Partial<CustomOptions>);
  return (
    <>
      <Group title="Opening hand">
        <Row
          label="Free mulligans"
          control={
            <NumberInput
              aria-label="Free mulligans"
              value={s.freeMulligans}
              min={0}
              max={5}
              onValue={(v) => set('freeMulligans', v)}
            />
          }
        />
        <Row
          label="Mulligan"
          control={
            <RowSelect
              value={s.mulliganType}
              onChange={(v) => set('mulliganType', v)}
              options={MULLIGANS.map(([value, label]) => ({ value, label }))}
              ariaLabel="Mulligan"
            />
          }
        />
        <OptionalNumber
          label="Starting life"
          on={s.customLife}
          onToggle={(v) => set('customLife', v)}
          value={s.life}
          min={1}
          max={100}
          onValue={(v) => set('life', v)}
        />
        <OptionalNumber
          label="Starting hand size"
          on={s.customHandSize}
          onToggle={(v) => set('customHandSize', v)}
          value={s.handSize}
          min={0}
          max={20}
          onValue={(v) => set('handSize', v)}
        />
      </Group>
      <Group title="Variants">
        <SwitchRow label="Planechase" checked={s.planechase} onChange={(v) => set('planechase', v)} />
        <SwitchRow
          label="Emblem cards (experimental)"
          checked={s.emblems}
          onChange={(v) => set('emblems', v)}
        />
        {s.emblems ? (
          <>
            <Row
              label="Per-player emblems"
              control={
                <div className={WIDE}>
                  <DeckPicker
                    value={s.perPlayerEmblems}
                    onChange={(v) => set('perPlayerEmblems', v)}
                    noneLabel="None"
                    ariaLabel="Per-player emblems"
                  />
                </div>
              }
            />
            <Row
              label="Starting player's emblems"
              control={
                <div className={WIDE}>
                  <DeckPicker
                    value={s.globalEmblems}
                    onChange={(v) => set('globalEmblems', v)}
                    noneLabel="None"
                    ariaLabel="Starting player's emblems"
                  />
                </div>
              }
            />
          </>
        ) : null}
      </Group>
    </>
  );
}

type MatchFields = Pick<TableSettings, 'winsNeeded' | 'skill' | 'timeLimit' | 'bufferTime'>;

/**
 * "Match" / "Matches": wins needed, skill level, the clock and its buffer. A tournament's "One game, everyone"
 * (`singleGame`, with `onSingleGame`) makes every match a single game: wins needed is fixed at one.
 */
export function MatchPage({
  value: s,
  onChange,
  clockHint,
  singleGame = false,
  onSingleGame,
}: {
  value: MatchFields;
  onChange: (patch: Partial<MatchFields>) => void;
  clockHint: string;
  singleGame?: boolean;
  onSingleGame?: (v: boolean) => void;
}) {
  return (
    <>
      <Group>
        {onSingleGame ? (
          <SwitchRow
            label="One game, everyone"
            hint="Every match is a single game."
            checked={singleGame}
            onChange={onSingleGame}
          />
        ) : null}
        <Row
          label="Wins needed"
          hint={singleGame ? 'One game decides it.' : undefined}
          control={
            <NumberInput
              aria-label="Wins needed"
              value={singleGame ? 1 : s.winsNeeded}
              min={1}
              max={5}
              disabled={singleGame}
              onValue={(v) => onChange({ winsNeeded: v })}
            />
          }
        />
        <Row
          label="Skill level"
          control={
            <RowSelect
              value={s.skill}
              onChange={(v) => onChange({ skill: v })}
              options={SKILL_LEVELS.map(([value, label]) => ({ value, label }))}
              ariaLabel="Skill level"
            />
          }
        />
      </Group>
      <Group title="Clock">
        <Row
          label="Time limit"
          hint={clockHint}
          control={
            <RowSelect
              value={s.timeLimit}
              onChange={(v) => onChange({ timeLimit: v })}
              options={TIME_LIMITS.map(([value, label]) => ({ value, label }))}
              ariaLabel="Time limit"
            />
          }
        />
        <Row
          label="Buffer time"
          hint="Free time on each decision before the clock runs."
          control={
            <RowSelect
              value={s.bufferTime}
              onChange={(v) => onChange({ bufferTime: v })}
              options={BUFFER_TIMES.map(([value, label]) => ({ value, label }))}
              ariaLabel="Buffer time"
            />
          }
        />
      </Group>
    </>
  );
}

type JoinFields = Pick<TableSettings, 'spectators' | 'rollback' | 'rated' | 'quitRatio' | 'minimumRating'> &
  Partial<Pick<TableSettings, 'edhPowerLevel'>>;

/** "Who may join": spectators, rollbacks, rated; the quit ratio and rating limits, and (tables) the EDH power level */
export function JoinRulesPage({
  value: s,
  onChange,
}: {
  value: JoinFields;
  onChange: (patch: Partial<JoinFields>) => void;
}) {
  return (
    <>
      <Group>
        <SwitchRow
          label="Spectators"
          hint="Others can watch the games."
          checked={s.spectators}
          onChange={(v) => onChange({ spectators: v })}
        />
        <SwitchRow
          label="Rollbacks"
          hint="Players can ask to go back to an earlier turn."
          checked={s.rollback}
          onChange={(v) => onChange({ rollback: v })}
        />
        <SwitchRow
          label="Rated"
          hint="The results count toward the players' ratings."
          checked={s.rated}
          onChange={(v) => onChange({ rated: v })}
        />
      </Group>
      <Group title="Limits">
        <Row
          label="Max quit ratio (%)"
          hint="Players who quit more of their matches can't join."
          control={
            <NumberInput
              aria-label="Max quit ratio (%)"
              value={s.quitRatio}
              min={0}
              max={100}
              step={5}
              onValue={(v) => onChange({ quitRatio: v })}
            />
          }
        />
        <Row
          label="Minimum rating"
          hint="Players rated lower can't join."
          control={
            <NumberInput
              aria-label="Minimum rating"
              value={s.minimumRating}
              min={0}
              max={3000}
              step={10}
              onValue={(v) => onChange({ minimumRating: v })}
            />
          }
        />
        {s.edhPowerLevel !== undefined ? (
          <Row
            label="EDH power level"
            hint="0 lets any deck in; otherwise stronger decks can't join."
            control={
              <NumberInput
                aria-label="EDH power level"
                value={s.edhPowerLevel}
                min={0}
                max={100}
                step={5}
                onValue={(v) => onChange({ edhPowerLevel: v })}
              />
            }
          />
        ) : null}
      </Group>
    </>
  );
}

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
        <Button>
          <Save className="size-4" /> Profiles
        </Button>
      }
    >
      <DropdownLabel>Load</DropdownLabel>
      <DropdownItem onSelect={() => onLoad('last')}>Last used</DropdownItem>
      <DropdownItem disabled={!saved['1']} onSelect={() => onLoad('1')}>
        Profile 1
      </DropdownItem>
      <DropdownItem disabled={!saved['2']} onSelect={() => onLoad('2')}>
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
