/**
 * The pieces the New table and New tournament dialogs share: titled sections, seat rows, switches, the match and
 * "who may join" sections, the custom options section (CustomOptionsDialog, docs/spec/client-behavior.md §3.3) and
 * the saved-profiles menu (§3.4).
 */
import clsx from 'clsx';
import { ChevronDown, ChevronRight, Save } from 'lucide-react';
import { useState } from 'react';
import { sectionLabel } from '@/components/ui/classes';
import { DropdownItem, DropdownLabel, DropdownMenu, DropdownSeparator } from '@/components/ui/menu';
import { Button, Field, Input, SectionTitle, Select, Switch, Tooltip } from '@/components/ui/primitives';
import { DeckPicker } from '@/features/decks/DeckPicker';
import {
  BUFFER_TIMES,
  clampInput,
  customCount,
  MULLIGANS,
  SKILL_LEVELS,
  TIME_LIMITS,
  type CustomOptions,
  type TableProfile,
  type TableSettings,
} from './tableSettings';

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <SectionTitle className="mb-3">{title}</SectionTitle>
      <div className="grid grid-cols-2 gap-4">{children}</div>
    </section>
  );
}

export function Seat({
  label,
  name,
  type,
  children,
}: {
  label: string;
  name: string;
  type?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 rounded-md bg-bg-1/60 px-3 py-2 shadow-[inset_0_0_0_1px_var(--color-line)]">
      <div className="w-28 shrink-0">
        <SectionTitle as="div">{label}</SectionTitle>
        <div className="truncate text-sm text-fg">{name}</div>
      </div>
      {type}
      <div className="flex min-w-0 flex-1 items-center">{children}</div>
    </div>
  );
}

/** an AI seat's skill, 1–10 */
export function SkillInput({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <Tooltip content="AI skill (1–10)">
      <label className="flex shrink-0 items-center gap-1.5 text-xs text-fg-muted">
        Skill
        <span className="w-14">
          <Input
            type="number"
            min={1}
            max={10}
            value={value}
            onChange={(e) => onChange(clampInput(e.target.value, 1, 10))}
          />
        </span>
      </label>
    </Tooltip>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label className="flex h-9 items-center justify-between gap-3 rounded-md px-3 text-sm text-fg-2 shadow-[inset_0_0_0_1px_var(--color-line)]">
      {label}
      <Switch checked={checked} onChange={onChange} ariaLabel={label} disabled={disabled} />
    </label>
  );
}

function Optional({
  label,
  on,
  onToggle,
  children,
}: {
  label: string;
  on: boolean;
  onToggle: (v: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span className="flex items-center justify-between font-medium text-fg-2">
        {label}
        <Switch checked={on} onChange={onToggle} ariaLabel={`Custom ${label.toLowerCase()}`} />
      </span>
      {children}
    </div>
  );
}

/** "Custom options (N)": folded until asked for, with the count of options that differ from the defaults */
export function CustomOptionsSection({
  value: s,
  onChange,
}: {
  value: CustomOptions;
  onChange: (patch: Partial<CustomOptions>) => void;
}) {
  const set = <K extends keyof CustomOptions>(key: K, value: CustomOptions[K]) =>
    onChange({ [key]: value } as Partial<CustomOptions>);
  const [open, setOpen] = useState(false);
  const count = customCount(s);
  return (
    <section>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={clsx('flex items-center gap-1.5 hover:text-fg', sectionLabel)}
        aria-expanded={open}
      >
        {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        Custom options{count ? ` (${count})` : ''}
      </button>
      {open ? (
        <div className="mt-3 grid grid-cols-2 gap-4">
          <Field label="Free mulligans">
            <Input
              type="number"
              min={0}
              max={5}
              value={s.freeMulligans}
              onChange={(e) => set('freeMulligans', clampInput(e.target.value, 0, 5))}
            />
          </Field>
          <Field label="Mulligan">
            <Select
              value={s.mulliganType}
              onChange={(v) => set('mulliganType', v)}
              options={MULLIGANS.map(([value, label]) => ({ value, label }))}
            />
          </Field>
          <Optional label="Starting life" on={s.customLife} onToggle={(v) => set('customLife', v)}>
            <Input
              type="number"
              min={1}
              max={100}
              disabled={!s.customLife}
              value={s.life}
              onChange={(e) => set('life', clampInput(e.target.value, 1, 100))}
            />
          </Optional>
          <Optional
            label="Starting hand size"
            on={s.customHandSize}
            onToggle={(v) => set('customHandSize', v)}
          >
            <Input
              type="number"
              min={0}
              max={20}
              disabled={!s.customHandSize}
              value={s.handSize}
              onChange={(e) => set('handSize', clampInput(e.target.value, 0, 20))}
            />
          </Optional>
          <Toggle label="Planechase" checked={s.planechase} onChange={(v) => set('planechase', v)} />
          <Toggle
            label="Emblem cards (experimental)"
            checked={s.emblems}
            onChange={(v) => set('emblems', v)}
          />
          {s.emblems ? (
            <>
              <Field label="Per-player emblems">
                <DeckPicker
                  value={s.perPlayerEmblems}
                  onChange={(v) => set('perPlayerEmblems', v)}
                  noneLabel="None"
                />
              </Field>
              <Field label="Starting player's emblems">
                <DeckPicker
                  value={s.globalEmblems}
                  onChange={(v) => set('globalEmblems', v)}
                  noneLabel="None"
                />
              </Field>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

type MatchFields = Pick<TableSettings, 'winsNeeded' | 'skill' | 'timeLimit' | 'bufferTime'>;

/** "Match" / "Matches": wins needed (one, fixed, with `singleGame`), skill level, the clock and its buffer */
export function MatchSection({
  title,
  value: s,
  onChange,
  clockHint,
  singleGame = false,
}: {
  title: string;
  value: MatchFields;
  onChange: (patch: Partial<MatchFields>) => void;
  clockHint: string;
  singleGame?: boolean;
}) {
  return (
    <Section title={title}>
      <Field label="Wins needed" hint={singleGame ? 'One game decides it.' : undefined}>
        <Input
          type="number"
          min={1}
          max={5}
          value={singleGame ? 1 : s.winsNeeded}
          disabled={singleGame}
          onChange={(e) => onChange({ winsNeeded: clampInput(e.target.value, 1, 5) })}
        />
      </Field>
      <Field label="Skill level">
        <Select
          value={s.skill}
          onChange={(v) => onChange({ skill: v })}
          options={SKILL_LEVELS.map(([value, label]) => ({ value, label }))}
        />
      </Field>
      <Field label="Time limit" hint={clockHint}>
        <Select
          value={s.timeLimit}
          onChange={(v) => onChange({ timeLimit: v })}
          options={TIME_LIMITS.map(([value, label]) => ({ value, label }))}
        />
      </Field>
      <Field label="Buffer time" hint="Free time on each decision before the clock runs.">
        <Select
          value={s.bufferTime}
          onChange={(v) => onChange({ bufferTime: v })}
          options={BUFFER_TIMES.map(([value, label]) => ({ value, label }))}
        />
      </Field>
    </Section>
  );
}

type JoinFields = Pick<TableSettings, 'spectators' | 'rollback' | 'rated' | 'quitRatio' | 'minimumRating'> &
  Partial<Pick<TableSettings, 'edhPowerLevel'>>;

/** "Who may join": spectators, rollbacks, rated; the quit ratio and rating limits, and (tables) the EDH power level */
export function JoinRulesSection({
  value: s,
  onChange,
}: {
  value: JoinFields;
  onChange: (patch: Partial<JoinFields>) => void;
}) {
  const limits = (
    <>
      <Field label="Max quit ratio (%)">
        <Input
          type="number"
          min={0}
          max={100}
          step={5}
          value={s.quitRatio}
          onChange={(e) => onChange({ quitRatio: clampInput(e.target.value, 0, 100) })}
        />
      </Field>
      <Field label="Minimum rating">
        <Input
          type="number"
          min={0}
          max={3000}
          step={10}
          value={s.minimumRating}
          onChange={(e) => onChange({ minimumRating: clampInput(e.target.value, 0, 3000) })}
        />
      </Field>
      {s.edhPowerLevel !== undefined ? (
        <Field label="EDH power level">
          <Input
            type="number"
            min={0}
            max={100}
            step={5}
            value={s.edhPowerLevel}
            onChange={(e) => onChange({ edhPowerLevel: clampInput(e.target.value, 0, 100) })}
          />
        </Field>
      ) : null}
    </>
  );
  return (
    <Section title="Who may join">
      <div className="col-span-2 grid grid-cols-3 gap-4">
        <Toggle label="Spectators" checked={s.spectators} onChange={(v) => onChange({ spectators: v })} />
        <Toggle label="Rollbacks" checked={s.rollback} onChange={(v) => onChange({ rollback: v })} />
        <Toggle label="Rated" checked={s.rated} onChange={(v) => onChange({ rated: v })} />
      </div>
      {/* three limits share a row of three; two take the section's two columns */}
      {s.edhPowerLevel !== undefined ? (
        <div className="col-span-2 grid grid-cols-3 gap-4">{limits}</div>
      ) : (
        limits
      )}
    </Section>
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
        <Button variant="ghost" className="mr-auto">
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
