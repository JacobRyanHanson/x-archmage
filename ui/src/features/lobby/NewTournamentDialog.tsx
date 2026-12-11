/**
 * New tournament (NewTournamentDialog, docs/spec/client-behavior.md §3.2), on one page: the event as tiles (the
 * server's tournament types, as an event and how it is paired), then what the event needs (the boosters as packs to
 * click, a cube or a random pool and the draft timing; the game and deck type for constructed), the players as seats,
 * and the matches, who may join and the house rules folded away; on the right, the tournament as the lobby will show
 * it. Create saves the "last" profile, creates the table, seats the AIs and joins you.
 */
import {
  Box,
  Ellipsis,
  FileUp,
  Layers,
  Package,
  Search,
  Swords,
  Trophy,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { bridgeApi, errorMessage } from '@/bridge/client';
import type { DeckCardLists, PlayerType, TournamentOptions } from '@/bridge/types';
import { DropdownItem, DropdownMenu } from '@/components/ui/menu';
import { Button, Dialog, ErrorLine, Input, Switch } from '@/components/ui/primitives';
import {
  FieldRow,
  Fold,
  FormSection,
  LabeledSelect,
  Row,
  Stepper,
  Tile,
  TileGrid,
} from '@/components/ui/settings';
import { DeckPicker } from '@/features/decks/DeckPicker';
import { deckAt } from '@/features/decks/library';
import { useApp } from '@/state/app';
import { currentHost, usePrefs } from '@/state/prefs';
import { addEmblems } from './createTable';
import { createTournament } from './createTournament';
import {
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
  SeatGrid,
  SegmentedField,
  type Pip,
} from './dialogParts';
import {
  EVENT_TILES,
  eventsOf,
  splitTournamentType,
  startingDefaults,
  tournamentTypeFor,
  type Pairing,
  type TournamentEvent,
} from './formats';
import { useLobby } from './lobby-store';
import { SKILLS, aiName, changedText, clockText, houseSummary, joinSummary } from './summaries';
import { tournamentChoices, type TournamentChoices } from './tableChoices';
import { seatName, type TableProfile } from './tableSettings';
import {
  cascade,
  checkTournament,
  CONSTRUCTION_MAX,
  CONSTRUCTION_MIN,
  DRAFT_TIMINGS,
  isCubeFromDeck,
  loadTournamentProfile,
  packsFor,
  poolKind,
  randomPool,
  toTournamentOptions,
  tournamentPlayers,
  tournamentRounds,
  tournamentSeatType,
  type TournamentSettings,
} from './tournamentSettings';

const JUMPSTART_MAX = 300000;

const EVENT_ICONS: Record<string, LucideIcon> = {
  'Booster Draft': Layers,
  Sealed: Package,
  'Booster Draft (Cube)': Box,
  Jumpstart: Zap,
  Constructed: Swords,
};
/** an event's icon */
function eventIcon(event: string) {
  const Icon = EVENT_ICONS[event] ?? Ellipsis;
  return <Icon />;
}

const BUILD_MINUTES = Array.from({ length: (CONSTRUCTION_MAX - CONSTRUCTION_MIN) / 2 + 1 }, (_, i) => {
  const m = CONSTRUCTION_MIN + i * 2;
  return { value: String(m), label: `${m} minutes` };
});

/** a set's pack colour, the same every time: a hue from its code */
function packHue(code: string): number {
  let h = 0;
  for (const c of code) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

/** mounted while open, so every open starts from the "last" profile (onLoadSettings(0)) */
export function NewTournamentDialog({ onClose }: { onClose: () => void }) {
  const [server, setServer] = useState<TournamentChoices | null>(null);
  const [s, setS] = useState(() => loadTournamentProfile(usePrefs.getState().tournamentProfiles.last));
  // subscribed: a profile just saved shows in the menu at once
  const savedProfiles = usePrefs((p) => p.tournamentProfiles);
  // a custom Jumpstart type's packs file, chosen with the type and never saved
  const [jumpstart, setJumpstart] = useState<{ name: string; text: string } | null>(null);
  const [choosingSets, setChoosingSets] = useState(false);
  const [pickingPack, setPickingPack] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const username = useApp((state) => state.username) ?? '';

  useEffect(() => {
    void tournamentChoices()
      .then(setServer)
      .catch(() => setError('The server did not send its tournament types.'));
  }, []);

  const set = <K extends keyof TournamentSettings>(key: K, value: TournamentSettings[K]) =>
    setS((prev) => ({ ...prev, [key]: value }));
  const patch = (p: Partial<TournamentSettings>) => setS((prev) => ({ ...prev, ...p }));
  const type = server?.tournamentTypes.find((t) => t.name === s.tournamentType) ?? server?.tournamentTypes[0];
  const kind = poolKind(type);
  const players = tournamentPlayers(type, s);
  const seats = Array.from({ length: players - 1 }, (_, i) => i);
  const types = server?.playerTypes ?? ['HUMAN'];
  const aiTypes = types.filter((t) => t !== 'HUMAN');
  const seatTypes = seats.map((i) => tournamentSeatType(s, i, types));
  const setCodes = useMemo(() => server?.sets.map((x) => x.code) ?? [], [server]);
  // looked up per set and per pack on every render (each keystroke in the name): kept as a Set and a Map
  const knownSets = useMemo(() => new Set(setCodes), [setCodes]);
  const setNames = useMemo(() => new Map(server?.sets.map((x) => [x.code, x.name] as const)), [server]);
  const packs = type && kind === 'packs' ? packsFor(type, s, setCodes) : [];
  const packKey = type?.draft ? 'packsDraft' : 'packsSealed';
  const randomPacks = s.randomPacks?.filter((code) => knownSets.has(code)) ?? setCodes;
  const gameType = server?.gameTypes.find((g) => g.name === s.gameType) ?? server?.gameTypes[0];
  const deckType =
    s.deckType && server?.deckTypes.includes(s.deckType) ? s.deckType : (server?.deckTypes[0] ?? '');
  const cube =
    s.draftCube && server?.draftCubes.includes(s.draftCube) ? s.draftCube : (server?.draftCubes[0] ?? null);
  const rounds = tournamentRounds(s, players);

  const events = eventsOf(server?.tournamentTypes.map((t) => t.name) ?? []);
  const { event: currentEvent, pairing } = splitTournamentType(type?.name ?? s.tournamentType);
  const event = events.find((e) => e.event === currentEvent);
  const tiles = EVENT_TILES.filter((t) => events.some((e) => e.event === t.event));
  const more = events.filter((e) => !EVENT_TILES.some((t) => t.event === e.event));
  const inMore = more.some((e) => e.event === currentEvent);

  /** the settings as shown, the defaults resolved, the way a profile saves them */
  const resolved = (): TournamentSettings => ({
    ...s,
    tournamentType: type?.name ?? s.tournamentType,
    players,
    seatTypes,
    gameType: gameType?.name ?? s.gameType,
    deckType,
    draftCube: cube,
    rounds,
    ...(type && kind === 'packs' ? (type.draft ? { packsDraft: packs } : { packsSealed: packs }) : {}),
  });
  const saveProfile = (profile: TableProfile) =>
    usePrefs
      .getState()
      .set('tournamentProfiles', { ...usePrefs.getState().tournamentProfiles, [profile]: resolved() });
  const loadSaved = (profile: TableProfile | 'default') => {
    setS(
      loadTournamentProfile(
        profile === 'default' ? undefined : usePrefs.getState().tournamentProfiles[profile],
      ),
    );
    setError(null);
  };

  const chooseType = (name: string) => {
    // the player count carries over (clamped to the new type); a custom Jumpstart asks for its packs file
    setS((prev) => ({ ...prev, tournamentType: name, players }));
    setJumpstart(null);
    if (/.*Jumpstart.*Custom.*/.test(name)) jumpstartInput.current?.click();
  };
  const chooseEvent = (e: TournamentEvent) => chooseType(tournamentTypeFor(e, pairing ?? 'swiss'));
  const jumpstartInput = useRef<HTMLInputElement>(null);
  const create = async () => {
    const roomId = useLobby.getState().roomId;
    if (!roomId || !username || !type) return;
    setError(null);
    const pool = kind === 'random' ? randomPool(type, randomPacks, players) : { codes: packs, note: null };
    const cubeDeck: DeckCardLists | null =
      kind === 'cube' && isCubeFromDeck(cube) && s.cubeDeck ? await deckAt(s.cubeDeck) : null;
    const problem = checkTournament(
      type,
      { ...s, draftCube: cube },
      {
        codes: pool.codes,
        playerTypes: ['HUMAN', ...seatTypes],
        cubeCards: cubeDeck?.cards?.length ?? 0,
      },
    );
    if (problem) {
      // a toast each time, so a second try that still fails shows again
      useApp.getState().notify({ tone: 'danger', title: problem });
      return;
    }
    if (pool.note) useApp.getState().showMessage('Information', pool.note);
    setBusy(true);
    try {
      const prefs = usePrefs.getState();
      const base = await bridgeApi<TournamentOptions>('newTournamentOptions', s.name, '', s.singleGame);
      const options = toTournamentOptions(base, resolved(), {
        type,
        seatTypes,
        banned: prefs.ignoreList[currentHost(prefs)] ?? [],
        codes: pool.codes,
        gameType: gameType?.name ?? '',
        deckType,
        cubeDeck,
        jumpstartPacks: jumpstart?.text ?? null,
      });
      await addEmblems(options.matchOptions, s);
      // the "last" profile is saved before the server is asked
      saveProfile('last');
      const joined = await createTournament({
        roomId,
        username,
        options,
        seatTypes,
        seatSkills: s.seatSkills,
        deck: s.deck,
      });
      if (joined) onClose();
    } catch (e) {
      useApp.getState().showMessage('Error', errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const join = joinSummary(s);
  const start = startingDefaults(
    kind ? 'Two Player Duel' : (gameType?.name ?? ''),
    kind ? 'Limited' : deckType,
  );
  const house = houseSummary(s, start);
  const open = seatTypes.filter((t) => t === 'HUMAN').length;
  const ais = seatTypes.length - open;
  const matchText = s.singleGame
    ? 'One game each'
    : `First to ${s.winsNeeded}, ${clockText(s).replace(/ each/, '').toLowerCase()}`;
  const roundCount = type?.elimination ? Math.ceil(Math.log2(Math.max(2, players))) : rounds;
  const clockMinutes = Number(/\d+/.exec(s.timeLimit)?.[0] ?? 0);
  // the whole event at its longest, to the nearest half hour: building, then every round's two clocks run out
  const hours = Math.max(
    0.5,
    Math.round((roundCount * clockMinutes * 2 + (kind ? s.constructionMinutes : 0)) / 30) / 2,
  );
  const seatAi = (i: number, toAi: boolean) =>
    set(
      'seatTypes',
      cascade(
        seatTypes,
        i,
        (toAi
          ? type?.limited && aiTypes.includes('COMPUTER_DRAFT_BOT')
            ? 'COMPUTER_DRAFT_BOT'
            : (aiTypes.find((t) => t !== 'COMPUTER_DRAFT_BOT') ?? aiTypes[0]!)
          : 'HUMAN') as PlayerType,
      ),
    );

  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? undefined : onClose())}
      title={<NameTitle kind="New tournament" value={s.name} onChange={(v) => set('name', v)} />}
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
              disabled={!type}
              disabledReason={
                server ? 'The server offers no tournament types' : "Waiting for the server's tournament types"
              }
              onClick={() => void create()}
            >
              Create tournament
            </Button>
          }
        />
      }
    >
      <input
        ref={jumpstartInput}
        type="file"
        accept=".txt"
        hidden
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          const text = await file.text();
          if (text.length > JUMPSTART_MAX) {
            useApp
              .getState()
              .showMessage(
                'Chosen file too big',
                'Jumpstart Packs data is too long.  Please trim or choose another file.',
              );
            setJumpstart({ name: file.name, text: '' });
          } else setJumpstart({ name: file.name, text });
        }}
      />
      <DialogColumns
        side={
          <LobbyPreview
            icon={<Trophy />}
            name={s.name}
            locked={!!s.password}
            kind={`${type?.name ?? s.tournamentType} · ${kind ? 'Limited' : deckType}`}
            username={username}
            seats={['you' as Pip, ...seatTypes.map((t): Pip => (t === 'HUMAN' ? 'open' : 'ai'))]}
            chips={
              kind === 'packs'
                ? packs
                : kind === 'cube'
                  ? cube
                    ? [cube]
                    : []
                  : kind === 'random'
                    ? [randomPacks.length === setCodes.length ? 'Every set' : `${randomPacks.length} sets`]
                    : []
            }
            facts={[
              ['Players', open ? `${players} (${open} seat${open > 1 ? 's' : ''} open)` : String(players)],
              ['Rounds', type?.elimination ? 'Elimination' : `${rounds} Swiss rounds`],
              ['Matches', matchText],
              ...(kind ? ([['Building', `${s.constructionMinutes} min`]] as [string, string][]) : []),
              ['Rules', changedText(house) ?? 'The game’s own'],
              ['Joining', changedText(join) ?? 'Anyone'],
            ]}
            notes={
              clockMinutes && !s.singleGame ? (
                <>
                  <b className="font-semibold text-fg-2">
                    Up to about {hours} hour{hours === 1 ? '' : 's'}
                  </b>{' '}
                  for the whole event, as a rough guide:{' '}
                  {kind ? `${s.constructionMinutes} min building, then ` : ''}
                  {roundCount} round{roundCount > 1 ? 's' : ''} of up to {clockMinutes * 2} min (both players’
                  clocks)
                  {type?.draft ? ', after the draft' : ''}.
                </>
              ) : ais ? (
                'The AIs take their seats when you create the tournament.'
              ) : null
            }
          />
        }
      >
        {error ? (
          <div className="mt-4">
            <ErrorLine error={error} />
          </div>
        ) : null}
        <FormSection title="Event">
          <TileGrid label="Event" cols={tiles.length + (more.length ? 1 : 0)}>
            {tiles.map((t) => {
              const e = events.find((x) => x.event === t.event)!;
              return (
                <Tile
                  key={t.event}
                  selected={currentEvent === t.event}
                  icon={eventIcon(t.event)}
                  label={t.label}
                  note={t.note}
                  onSelect={() => chooseEvent(e)}
                />
              );
            })}
            {more.length ? (
              <DropdownMenu
                align="end"
                trigger={
                  // a real box (not display: contents): the menu opens from where its trigger is measured
                  <div className="grid">
                    <Tile
                      selected={inMore}
                      icon={<Ellipsis />}
                      label={inMore ? currentEvent : 'More'}
                      note={inMore ? 'Choose another event' : 'Random, rich man, reshuffled…'}
                      onSelect={() => undefined}
                    />
                  </div>
                }
              >
                {more.map((e) => (
                  <DropdownItem key={e.event} onSelect={() => chooseEvent(e)}>
                    {e.event}
                  </DropdownItem>
                ))}
              </DropdownMenu>
            ) : null}
          </TileGrid>
          <div className="mt-3.5 flex flex-wrap items-center gap-x-6 gap-y-3">
            {event && (event.types.swiss || event.types.elimination) ? (
              <SegmentedField<Pairing>
                label="Pairing"
                value={pairing ?? 'swiss'}
                onChange={(v) => event && chooseType(tournamentTypeFor(event, v))}
                options={[
                  {
                    value: 'swiss',
                    label: 'Swiss',
                    disabled: !event.types.swiss,
                    reason: `${event.event} has no Swiss pairing on this server`,
                  },
                  {
                    value: 'elimination',
                    label: 'Elimination',
                    disabled: !event.types.elimination,
                    reason: `${event.event} has no elimination pairing on this server`,
                  },
                ]}
              />
            ) : null}
            {type && !type.elimination ? (
              <div className="flex items-center gap-2.5">
                <span className="text-[12.5px] text-fg-muted">Rounds</span>
                <Stepper
                  ariaLabel="Swiss rounds"
                  value={rounds}
                  min={2}
                  max={10}
                  onChange={(v) => set('rounds', v)}
                />
              </div>
            ) : null}
            {type?.jumpstart && /.*Jumpstart.*Custom.*/.test(type.name) ? (
              <div className="flex items-center gap-2.5">
                <span className="text-[12.5px] text-fg-muted">{jumpstart?.name ?? 'Packs file (.txt)'}</span>
                <Button size="sm" onClick={() => jumpstartInput.current?.click()}>
                  <FileUp className="size-4" /> Choose file
                </Button>
              </div>
            ) : null}
          </div>
        </FormSection>

        {kind ? (
          <FormSection
            title={kind === 'cube' ? 'Cube' : kind === 'random' ? 'Sets' : 'Packs'}
            note={kind === 'packs' && packs.length ? 'click a pack to change its set' : undefined}
            aside={
              kind === 'packs' && packs.length > 1 ? (
                <span className="flex gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={packs.every((p) => p === packs[0])}
                    disabledReason="Every pack is already the same set"
                    onClick={() =>
                      set(
                        packKey,
                        packs.map(() => packs[0]!),
                      )
                    }
                  >
                    Same set for all
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!setCodes.length}
                    disabledReason="The server sent no sets to choose from"
                    onClick={() =>
                      set(
                        packKey,
                        packs.map(() => setCodes[Math.floor(Math.random() * setCodes.length)]!),
                      )
                    }
                  >
                    Random sets
                  </Button>
                </span>
              ) : null
            }
          >
            {kind === 'packs' && packs.length ? (
              <div className="flex flex-wrap items-stretch gap-3">
                {packs.map((code, i) => {
                  const hue = packHue(code);
                  return (
                    <button
                      key={i}
                      type="button"
                      aria-label={`Pack ${i + 1}: ${setNames.get(code) ?? code}`}
                      onClick={() => setPickingPack(i)}
                      className="flex w-[7.4rem] cursor-pointer flex-col gap-1 rounded-[10px] p-2.5 text-left shadow-[inset_0_0_0_1px_var(--color-line-strong)] transition-transform hover:-translate-y-0.5"
                      style={{
                        background: `linear-gradient(160deg, hsl(${hue} 32% 26%), hsl(${hue} 30% 12%) 70%)`,
                      }}
                    >
                      <span className="text-[11px] tracking-[0.08em] text-white/60 uppercase">
                        Pack {i + 1}
                      </span>
                      <span className="text-[22px] leading-tight font-bold tracking-wide text-white">
                        {code}
                      </span>
                      <span className="line-clamp-2 text-[11.5px] leading-snug text-white/80">
                        {setNames.get(code)}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : kind === 'cube' ? (
              <FieldRow cols={2}>
                <LabeledSelect
                  label="Draft cube"
                  value={cube ?? undefined}
                  onChange={(v) => set('draftCube', v)}
                  options={(server?.draftCubes ?? []).map((c) => ({ value: c, label: c }))}
                />
                {isCubeFromDeck(cube) ? (
                  <div className="flex min-w-0 flex-col gap-1.5">
                    <span className="text-[12.5px] font-medium text-fg-2">Cube deck</span>
                    <div className="flex">
                      <DeckPicker
                        value={s.cubeDeck}
                        onChange={(v) => set('cubeDeck', v)}
                        ariaLabel="Cube deck"
                      />
                    </div>
                  </div>
                ) : null}
              </FieldRow>
            ) : kind === 'random' ? (
              <Row
                label={`${randomPacks.length === setCodes.length ? 'Every set' : `${randomPacks.length} sets`} in the pool`}
                hint={<span className="line-clamp-1">{randomPacks.join(' · ')}</span>}
                control={
                  <Button size="sm" variant="secondary" onClick={() => setChoosingSets(true)}>
                    Choose sets…
                  </Button>
                }
              />
            ) : null}
            <div className="mt-4">
              <FieldRow cols={type?.draft ? 2 : 1}>
                {type?.draft ? (
                  <LabeledSelect
                    label="Pick timer"
                    value={s.draftTiming}
                    onChange={(v) => set('draftTiming', v)}
                    options={DRAFT_TIMINGS.map(([value, label]) => ({ value, label }))}
                  />
                ) : null}
                <LabeledSelect
                  label="Deck building"
                  value={String(s.constructionMinutes)}
                  onChange={(v) => set('constructionMinutes', Number(v))}
                  options={BUILD_MINUTES}
                />
              </FieldRow>
            </div>
          </FormSection>
        ) : (
          <FormSection title="Format">
            <FieldRow cols={2}>
              <LabeledSelect
                label="Game type"
                value={gameType?.name}
                onChange={(v) => set('gameType', v)}
                options={(server?.gameTypes ?? []).map((g) => ({ value: g.name, label: g.name }))}
              />
              <LabeledSelect
                label="Deck type"
                value={deckType || undefined}
                onChange={(v) => set('deckType', v)}
                options={(server?.deckTypes ?? []).map((d) => ({ value: d, label: d }))}
              />
            </FieldRow>
          </FormSection>
        )}

        <FormSection
          title="Players"
          note={`${players} seats`}
          aside={
            type && type.minPlayers !== type.maxPlayers ? (
              <Stepper
                ariaLabel="Players"
                value={players}
                min={type.minPlayers}
                max={type.maxPlayers}
                onChange={(v) => set('players', v)}
              />
            ) : null
          }
        >
          <SeatGrid>
            <SeatCard kind="you" name="You" detail="Seat 1" username={username}>
              {kind ? (
                <span className="flex h-[34px] items-center rounded-[9px] bg-bg-0/60 px-3 text-[12.5px] text-fg-2 shadow-[inset_0_0_0_1px_var(--color-line)]">
                  Deck&nbsp;
                  <b className="font-semibold text-fg">
                    Built from your {kind === 'cube' ? 'cube picks' : 'packs'}
                  </b>
                </span>
              ) : (
                <div className="flex min-w-0 flex-1">
                  <DeckPicker value={s.deck} onChange={(v) => set('deck', v)} ariaLabel="Your deck" />
                </div>
              )}
            </SeatCard>
            {seats.map((i) => {
              const seatType = seatTypes[i]!;
              const ai = seatType !== 'HUMAN';
              return (
                <SeatCard
                  key={i}
                  kind={ai ? 'ai' : 'open'}
                  name={ai ? seatName(i) : 'Open seat'}
                  detail={ai ? `${aiName(seatType)}${kind ? '' : ' · plays your deck'}` : `Seat ${i + 2}`}
                  onKind={aiTypes.length ? (toAi) => seatAi(i, toAi) : undefined}
                >
                  {ai ? (
                    <SeatChip
                      label="Skill"
                      value={s.seatSkills[i] ?? 2}
                      options={SKILLS}
                      onChange={(v) => {
                        const skills = [...s.seatSkills];
                        skills[i] = v;
                        set('seatSkills', skills);
                      }}
                    />
                  ) : null}
                </SeatCard>
              );
            })}
          </SeatGrid>
        </FormSection>

        <FormSection title="Matches">
          <Fold
            defaultOpen
            title="Matches"
            summary={[
              { text: matchText, changed: s.singleGame || s.winsNeeded !== 2 || s.timeLimit !== 'MIN__25' },
            ]}
          >
            <Row
              labelled
              label="One game, everyone"
              hint="Every match is a single game"
              control={<SwitchControl checked={s.singleGame} onChange={(v) => set('singleGame', v)} />}
            />
            <div className="border-t border-line pt-2.5 pb-3.5">
              <MatchFields value={s} onChange={patch} singleGame={s.singleGame} />
            </div>
          </Fold>
          <Fold defaultOpen title="Who may join" summary={join}>
            <JoinRows value={s} onChange={patch} />
          </Fold>
          <Fold defaultOpen title="House rules" summary={house}>
            <HouseRows value={s} onChange={patch} start={start} />
          </Fold>
        </FormSection>
      </DialogColumns>
      {choosingSets && server ? (
        <SetPoolDialog
          sets={server.sets}
          selected={randomPacks}
          onClose={() => setChoosingSets(false)}
          onSave={(codes) => {
            set('randomPacks', codes);
            setChoosingSets(false);
          }}
        />
      ) : null}
      {pickingPack !== null && server ? (
        <SetPickDialog
          sets={server.sets}
          title={`Pack ${pickingPack + 1}`}
          current={packs[pickingPack] ?? ''}
          onClose={() => setPickingPack(null)}
          onPick={(code) => {
            // a booster's set is copied to every booster after it (packActionPerformed)
            set(packKey, cascade(packs, pickingPack, code));
            setPickingPack(null);
          }}
        />
      ) : null}
    </Dialog>
  );
}

function SwitchControl({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return <Switch checked={checked} onChange={onChange} ariaLabel="One game, everyone" />;
}

/** a booster's set: search the sets, click one */
function SetPickDialog({
  sets,
  title,
  current,
  onClose,
  onPick,
}: {
  sets: { code: string; name: string }[];
  title: string;
  current: string;
  onClose: () => void;
  onPick: (code: string) => void;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q
    ? sets.filter((x) => x.name.toLowerCase().includes(q) || x.code.toLowerCase().includes(q))
    : sets;
  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? undefined : onClose())}
      title={title}
      description="The set this booster is opened from, and every booster after it."
    >
      <div className="flex flex-col gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-muted" />
          <Input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && shown[0]) onPick(shown[0].code);
            }}
            placeholder="Find a set"
            className="pl-9"
            aria-label="Find a set"
          />
        </div>
        <ul className="flex max-h-[50vh] flex-col overflow-y-auto rounded-md shadow-[inset_0_0_0_1px_var(--color-line)]">
          {shown.map((x) => (
            <li key={x.code}>
              <button
                type="button"
                onClick={() => onPick(x.code)}
                className={
                  'flex h-9 w-full cursor-pointer items-center gap-3 px-3 text-left text-sm hover:bg-white/[0.04] ' +
                  (x.code === current ? 'text-accent' : 'text-fg-2')
                }
              >
                <span className="min-w-0 flex-1 truncate">{x.name}</span>
                <span className="font-mono text-xs text-fg-muted">{x.code}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}

/** "Select sets to be included in the pool" (RandomPacksSelectorDialog) */
function SetPoolDialog({
  sets,
  selected,
  onClose,
  onSave,
}: {
  sets: { code: string; name: string }[];
  selected: string[];
  onClose: () => void;
  onSave: (codes: string[]) => void;
}) {
  const [chosen, setChosen] = useState(() => new Set(selected));
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const shown = q
    ? sets.filter((x) => x.name.toLowerCase().includes(q) || x.code.toLowerCase().includes(q))
    : sets;
  const toggle = (code: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? undefined : onClose())}
      title="Sets in the pool"
      description="Boosters are opened from these sets at random."
      footer={
        <>
          <span className="mr-auto text-sm text-fg-muted">{chosen.size} chosen</span>
          <Button
            variant="primary"
            // in the sets' own order, newest first
            onClick={() => onSave(sets.map((x) => x.code).filter((code) => chosen.has(code)))}
          >
            Use these
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-muted" />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a set"
              className="pl-9"
              aria-label="Find a set"
            />
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setChosen(new Set([...chosen, ...shown.map((x) => x.code)]))}
          >
            All
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setChosen(new Set([...chosen].filter((c) => !shown.some((x) => x.code === c))))}
          >
            None
          </Button>
        </div>
        <ul className="flex max-h-[50vh] flex-col overflow-y-auto rounded-md shadow-[inset_0_0_0_1px_var(--color-line)]">
          {shown.map((x) => (
            <li key={x.code}>
              <label className="flex h-9 cursor-pointer items-center gap-3 px-3 text-sm text-fg-2 hover:bg-white/[0.03]">
                <input
                  type="checkbox"
                  checked={chosen.has(x.code)}
                  onChange={() => toggle(x.code)}
                  className="size-4 accent-[var(--color-accent)]"
                />
                <span className="min-w-0 flex-1 truncate">{x.name}</span>
                <span className="font-mono text-xs text-fg-muted">{x.code}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}
