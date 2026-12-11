/**
 * New table (NewTableDialog, docs/spec/client-behavior.md §3.1), on one page: the format as tiles (the server's game
 * types, as a format and how many play), the players as seats (open for people, or an AI with its deck), the match,
 * and who may join and the house rules folded away; on the right, the table as the lobby will show it. Create runs
 * the old sequence: save the "last" profile, create the table, seat the AIs, then join yourself with the password.
 */
import {
  ChevronDown,
  Crown,
  Dices,
  Ellipsis,
  Feather,
  Flame,
  Gem,
  Sparkles,
  Swords,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { PlayerType } from '@/bridge/types';
import { DropdownItem, DropdownMenu } from '@/components/ui/menu';
import { Button, Dialog, ErrorLine, Select } from '@/components/ui/primitives';
import { Fold, FormSection, Stepper, Tile, TileGrid } from '@/components/ui/settings';
import { useApp } from '@/state/app';
import { currentHost, usePrefs } from '@/state/prefs';
import { createTable } from './createTable';
import {
  AddSeatCard,
  DialogColumns,
  DialogFooter,
  HouseRows,
  JoinRows,
  LobbyPreview,
  MatchFields,
  NameTitle,
  PasswordButton,
  ProfilesMenu,
  SeatCard,
  SeatChip,
  SeatDeck,
  SeatGrid,
  SegmentedField,
  type Pip,
} from './dialogParts';
import {
  FORMAT_TILES,
  formatsOf,
  gameTypeFor,
  splitGameType,
  startingDefaults,
  type Format,
  type Seating,
} from './formats';
import { useLobby } from './lobby-store';
import { SKILLS, aiName, changedText, clockText, houseSummary, joinSummary } from './summaries';
import { tableChoices, type TableChoices } from './tableChoices';
import {
  checkTable,
  loadProfile,
  playersFor,
  seatName,
  seatType,
  type TableProfile,
  type TableSettings,
} from './tableSettings';

const FORMAT_ICONS: Record<string, LucideIcon> = {
  Classic: Swords,
  Commander: Crown,
  Brawl: Sparkles,
  Oathbreaker: Flame,
  'Tiny Leaders': Gem,
  'Momir Basic': Dices,
  'Freeform Commander': Feather,
};
/** a format's icon */
function formatIcon(format: string) {
  const Icon = FORMAT_ICONS[format] ?? Ellipsis;
  return <Icon />;
}

const RANGE_CHOICES = [
  { value: 'ONE', label: '1' },
  { value: 'TWO', label: '2' },
  { value: 'ALL', label: 'All' },
] as const;
const ATTACK_CHOICES = [
  { value: 'MULTIPLE', label: 'Anyone' },
  { value: 'LEFT', label: 'Left' },
  { value: 'RIGHT', label: 'Right' },
] as const;

/** mounted while open, so every open starts from the "last" profile (onLoadSettings(0)) */
export function NewTableDialog({ onClose }: { onClose: () => void }) {
  const [server, setServer] = useState<TableChoices | null>(null);
  const [s, setS] = useState<TableSettings>(() => loadProfile(usePrefs.getState().tableProfiles.last));
  // subscribed: a profile just saved shows in the menu at once
  const savedProfiles = usePrefs((p) => p.tableProfiles);
  // never saved: they start at "attack multiple" / "range all" on every open
  const [range, setRange] = useState<'ONE' | 'TWO' | 'ALL'>('ALL');
  const [attack, setAttack] = useState<'MULTIPLE' | 'LEFT' | 'RIGHT'>('MULTIPLE');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void tableChoices()
      .then(setServer)
      .catch(() => setError('The server did not send its game types.'));
  }, []);

  const username = useApp((state) => state.username) ?? '';
  const set = <K extends keyof TableSettings>(key: K, value: TableSettings[K]) =>
    setS((prev) => ({ ...prev, [key]: value }));
  const patch = (p: Partial<TableSettings>) => setS((prev) => ({ ...prev, ...p }));
  const gameType = server?.gameTypes.find((g) => g.name === s.gameType) ?? server?.gameTypes[0];
  // a saved deck type the server no longer offers falls back to its first, like the old combo box
  const deckType =
    !server || server.deckTypes.includes(s.deckType) ? s.deckType : (server.deckTypes[0] ?? s.deckType);
  const players = playersFor(gameType, s.players);
  const seats = Array.from({ length: players - 1 }, (_, i) => i);
  const types = server?.playerTypes ?? ['HUMAN'];
  const aiTypes = types.filter((t) => t !== 'HUMAN');
  const seatTypes = seats.map((i) => seatType(s, i, types));
  const setSeat = (i: number, p: { type?: PlayerType; skill?: number; deck?: string | null }) =>
    setS((prev) => {
      const next = {
        ...prev,
        seatTypes: [...prev.seatTypes],
        seatSkills: [...prev.seatSkills],
        seatDecks: [...prev.seatDecks],
      };
      // the seats before keep what they show (a seat's type falls back to the server's second type)
      for (let k = 0; k < i; k++) next.seatTypes[k] ??= seatTypes[k]!;
      if (p.type) next.seatTypes[i] = p.type;
      if (p.skill !== undefined) next.seatSkills[i] = p.skill;
      if (p.deck !== undefined) next.seatDecks[i] = p.deck;
      return next;
    });
  const multiplayer = gameType && (gameType.useRange || gameType.useAttackOption);

  const formats = formatsOf(server?.gameTypes.map((g) => g.name) ?? []);
  const { format: currentFormat, seating } = splitGameType(gameType?.name ?? s.gameType);
  const format = formats.find((f) => f.format === currentFormat);
  const tiles = FORMAT_TILES.filter((t) => formats.some((f) => f.format === t.format));
  const more = formats.filter((f) => !FORMAT_TILES.some((t) => t.format === f.format));
  const inMore = more.some((f) => f.format === currentFormat);
  const chooseFormat = (f: Format) => set('gameType', gameTypeFor(f, seating ?? 'duel'));
  const start = startingDefaults(gameType?.name ?? s.gameType, deckType);

  const saveProfile = (profile: TableProfile, settings: TableSettings = s) =>
    usePrefs.getState().set('tableProfiles', {
      ...usePrefs.getState().tableProfiles,
      [profile]: { ...settings, gameType: gameType?.name ?? settings.gameType, deckType, players, seatTypes },
    });
  const loadSaved = (profile: TableProfile | 'default') => {
    setS(loadProfile(profile === 'default' ? undefined : usePrefs.getState().tableProfiles[profile]));
    setError(null);
  };

  const create = async () => {
    const roomId = useLobby.getState().roomId;
    if (!roomId || !username || !gameType) return;
    const problem = checkTable(deckType, gameType.name);
    if (problem) {
      // a toast each time, so a second try that still fails shows again
      useApp.getState().notify({ tone: 'danger', title: problem });
      return;
    }
    setError(null);
    setBusy(true);
    // the "last" profile is saved before the server is asked
    saveProfile('last');
    const prefs = usePrefs.getState();
    const joined = await createTable({
      roomId,
      username,
      settings: { ...s, gameType: gameType.name, deckType },
      seatTypes,
      range,
      attack,
      banned: prefs.ignoreList[currentHost(prefs)] ?? [],
    });
    setBusy(false);
    if (joined) onClose();
  };

  const join = joinSummary(s);
  const house = houseSummary(s, start);
  const open = seatTypes.filter((t) => t === 'HUMAN').length;
  const ais = seatTypes.length - open;

  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? undefined : onClose())}
      title={<NameTitle kind="New table" value={s.name} onChange={(v) => set('name', v)} />}
      actions={<PasswordButton value={s.password} onChange={(v) => set('password', v)} />}
      width="2xl"
      bare
      footer={
        <DialogFooter
          profiles={
            <ProfilesMenu
              saved={savedProfiles}
              onLoad={loadSaved}
              onSave={(profile) => saveProfile(profile)}
            />
          }
          create={
            <Button
              variant="primary"
              loading={busy}
              disabled={!server}
              disabledReason="Waiting for the server's game types"
              onClick={() => void create()}
            >
              Create table
            </Button>
          }
        />
      }
    >
      <DialogColumns
        side={
          <LobbyPreview
            icon={formatIcon(currentFormat)}
            name={s.name}
            locked={!!s.password}
            kind={`${gameType?.name ?? s.gameType} · ${deckType}`}
            username={username}
            seats={['you' as Pip, ...seatTypes.map((t): Pip => (t === 'HUMAN' ? 'open' : 'ai'))]}
            facts={[
              ['Match', `First to ${s.winsNeeded} win${s.winsNeeded > 1 ? 's' : ''}`],
              ['Clock', clockText(s)],
              ['Rules', changedText(house) ?? 'The format’s own'],
              ['Joining', changedText(join) ?? 'Anyone'],
            ]}
            notes={
              <>
                <b className="font-semibold text-fg-2">Starts from your last table.</b>{' '}
                {open
                  ? `${open === 1 ? 'One seat waits' : `${open} seats wait`} for players${ais ? '; ' : '.'}`
                  : ''}
                {ais
                  ? `${open ? 'the' : 'The'} AI${ais > 1 ? 's take their seats' : ' takes its seat'} when you create the table.`
                  : ''}
              </>
            }
          />
        }
      >
        {error ? (
          <div className="mt-4">
            <ErrorLine error={error} />
          </div>
        ) : null}
        <FormSection title="Format" note="the game type, as a format and how many play">
          <TileGrid label="Format" cols={4}>
            {tiles.map((t) => {
              const f = formats.find((x) => x.format === t.format)!;
              return (
                <Tile
                  key={t.format}
                  selected={currentFormat === t.format}
                  icon={formatIcon(t.format)}
                  label={t.label}
                  note={t.note}
                  onSelect={() => chooseFormat(f)}
                />
              );
            })}
            {more.length ? (
              <DropdownMenu
                align="start"
                trigger={
                  // a real box (not display: contents): the menu opens from where its trigger is measured
                  <div className="grid">
                    <Tile
                      selected={inMore}
                      icon={<Ellipsis />}
                      label={inMore ? currentFormat : 'More'}
                      note={inMore ? 'Choose another format' : more.map((f) => f.format).join(', ')}
                      onSelect={() => undefined}
                    />
                  </div>
                }
              >
                {more.map((f) => (
                  <DropdownItem key={f.format} onSelect={() => chooseFormat(f)}>
                    {f.format}
                  </DropdownItem>
                ))}
              </DropdownMenu>
            ) : null}
          </TileGrid>
          <div className="mt-3.5 flex flex-wrap items-center gap-x-6 gap-y-3">
            {format && (format.types.duel || format.types.ffa) ? (
              <SegmentedField<Seating>
                label="Seats"
                value={seating ?? 'duel'}
                onChange={(v) => format && set('gameType', gameTypeFor(format, v))}
                options={[
                  {
                    value: 'duel',
                    label: 'Duel',
                    disabled: !format.types.duel,
                    reason: `${format.format} has no duel on this server`,
                  },
                  {
                    value: 'ffa',
                    label: 'Free-for-all',
                    disabled: !format.types.ffa,
                    reason: `${format.format} has no free-for-all on this server`,
                  },
                ]}
              />
            ) : null}
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="text-[12.5px] text-fg-muted">Deck type</span>
              <Select
                value={server ? deckType : undefined}
                onChange={(v) => set('deckType', v)}
                options={(server?.deckTypes ?? []).map((d) => ({ value: d, label: d }))}
                placeholder="Loading…"
                ariaLabel="Deck type"
                className="max-w-80 min-w-0 flex-1"
              />
            </div>
          </div>
        </FormSection>

        <FormSection
          title="Players"
          note={`${players} seats`}
          aside={
            gameType && gameType.minPlayers !== gameType.maxPlayers ? (
              <Stepper
                ariaLabel="Players"
                value={players}
                min={gameType.minPlayers}
                max={gameType.maxPlayers}
                onChange={(v) => set('players', v)}
              />
            ) : null
          }
        >
          <SeatGrid>
            <SeatCard kind="you" name="You" detail="Seat 1" username={username}>
              <SeatDeck value={s.deck} onChange={(v) => set('deck', v)} ariaLabel="Your deck" />
            </SeatCard>
            {seats.map((i) => {
              const type = seatTypes[i]!;
              const ai = type !== 'HUMAN';
              return (
                <SeatCard
                  key={i}
                  kind={ai ? 'ai' : 'open'}
                  name={ai ? seatName(i) : 'Open seat'}
                  detail={
                    ai ? (
                      aiTypes.length > 1 ? (
                        <AiTypeMenu value={type} types={aiTypes} onChange={(t) => setSeat(i, { type: t })} />
                      ) : (
                        aiName(type)
                      )
                    ) : (
                      `Seat ${i + 2}`
                    )
                  }
                  onKind={
                    aiTypes.length
                      ? (toAi) =>
                          setSeat(i, {
                            type: toAi
                              ? aiTypes.includes('COMPUTER_MAD')
                                ? 'COMPUTER_MAD'
                                : aiTypes[0]!
                              : 'HUMAN',
                          })
                      : undefined
                  }
                >
                  {ai ? (
                    <>
                      <SeatChip
                        label="Skill"
                        value={s.seatSkills[i] ?? 2}
                        options={SKILLS}
                        onChange={(v) => setSeat(i, { skill: v })}
                      />
                      <SeatDeck
                        value={s.seatDecks[i] ?? null}
                        onChange={(v) => setSeat(i, { deck: v })}
                        noneLabel={i ? "Same as the seat before's" : 'Same as yours'}
                        ariaLabel={`Player ${i + 2} deck`}
                      />
                    </>
                  ) : null}
                </SeatCard>
              );
            })}
            {gameType && players < gameType.maxPlayers ? (
              <AddSeatCard onAdd={() => set('players', players + 1)} />
            ) : null}
          </SeatGrid>
          {multiplayer ? (
            <div className="mt-3.5 flex flex-wrap items-center gap-x-6 gap-y-3">
              {gameType.useRange ? (
                <SegmentedField
                  label="Range of influence"
                  value={range}
                  onChange={setRange}
                  options={[...RANGE_CHOICES]}
                />
              ) : null}
              {gameType.useAttackOption ? (
                <SegmentedField
                  label="Attacks"
                  value={attack}
                  onChange={setAttack}
                  options={[...ATTACK_CHOICES]}
                />
              ) : null}
            </div>
          ) : null}
        </FormSection>

        <FormSection title="Match">
          <MatchFields value={s} onChange={patch} />
          <div className="mt-4">
            <Fold defaultOpen title="Who may join" summary={join}>
              <JoinRows value={s} onChange={patch} />
            </Fold>
            <Fold defaultOpen title="House rules" summary={house}>
              <HouseRows value={s} onChange={patch} start={start} />
            </Fold>
          </div>
        </FormSection>
      </DialogColumns>
    </Dialog>
  );
}

/** an AI seat's kind, picked from the server's AI types */
function AiTypeMenu({
  value,
  types,
  onChange,
}: {
  value: PlayerType;
  types: PlayerType[];
  onChange: (type: PlayerType) => void;
}) {
  return (
    <DropdownMenu
      align="start"
      trigger={
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-0.5 text-fg-muted hover:text-fg"
        >
          {aiName(value)}
          <ChevronDown className="size-3" />
        </button>
      }
    >
      {types.map((t) => (
        <DropdownItem key={t} onSelect={() => onChange(t)}>
          {aiName(t)}
        </DropdownItem>
      ))}
    </DropdownMenu>
  );
}
