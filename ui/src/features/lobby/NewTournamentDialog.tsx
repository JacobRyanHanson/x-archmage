/**
 * New tournament (NewTournamentDialog, docs/spec/client-behavior.md §3.2): the tournament type decides what shows —
 * the boosters, a cube or a random pool and the draft timing for limited types, the game and deck type for
 * constructed ones. The extra seats are people or AIs (who play your deck). Create saves the "last" profile, creates
 * the table, seats the AIs and joins you.
 */
import {
  Box,
  FileUp,
  Layers,
  Package,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Timer,
  Trophy,
  Users,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { bridgeApi, errorMessage } from '@/bridge/client';
import type { DeckCardLists, PlayerType, TournamentOptions, TournamentTypeView } from '@/bridge/types';
import { Button, Dialog, ErrorLine, Input } from '@/components/ui/primitives';
import { Group, Row, SettingsLayout } from '@/components/ui/settings';
import { DeckPicker } from '@/features/decks/DeckPicker';
import { deckAt } from '@/features/decks/library';
import { useApp } from '@/state/app';
import { currentHost, usePrefs } from '@/state/prefs';
import { addEmblems } from './createTable';
import { createTournament } from './createTournament';
import {
  CustomOptionsPage,
  JoinRulesPage,
  MatchPage,
  NumberInput,
  ProfilesMenu,
  RowSelect,
  Seat,
  SkillInput,
  WIDE,
} from './dialogParts';
import { useLobby } from './lobby-store';
import { tournamentChoices, type TournamentChoices } from './tableChoices';
import { customCount, PLAYER_TYPE_NAMES, seatName, type TableProfile } from './tableSettings';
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

/** mounted while open, so every open starts from the "last" profile (onLoadSettings(0)) */
export function NewTournamentDialog({ onClose }: { onClose: () => void }) {
  const [server, setServer] = useState<TournamentChoices | null>(null);
  const [s, setS] = useState(() => loadTournamentProfile(usePrefs.getState().tournamentProfiles.last));
  // a custom Jumpstart type's packs file, chosen with the type and never saved
  const [jumpstart, setJumpstart] = useState<{ name: string; text: string } | null>(null);
  const [choosingSets, setChoosingSets] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState<'tournament' | 'pool' | 'seats' | 'match' | 'join' | 'custom'>(
    'tournament',
  );
  const username = useApp((state) => state.username);

  useEffect(() => {
    void tournamentChoices()
      .then(setServer)
      .catch(() => setError('The server did not send its tournament types.'));
  }, []);

  const set = <K extends keyof TournamentSettings>(key: K, value: TournamentSettings[K]) =>
    setS((prev) => ({ ...prev, [key]: value }));
  const type = server?.tournamentTypes.find((t) => t.name === s.tournamentType) ?? server?.tournamentTypes[0];
  const kind = poolKind(type);
  const players = tournamentPlayers(type, s);
  const seats = Array.from({ length: players - 1 }, (_, i) => i);
  const types = server?.playerTypes ?? ['HUMAN'];
  const seatTypes = seats.map((i) => tournamentSeatType(s, i, types));
  const setCodes = useMemo(() => server?.sets.map((x) => x.code) ?? [], [server]);
  const packs = type && kind === 'packs' ? packsFor(type, s, setCodes) : [];
  const randomPacks = s.randomPacks?.filter((code) => setCodes.includes(code)) ?? setCodes;
  const gameType = server?.gameTypes.find((g) => g.name === s.gameType) ?? server?.gameTypes[0];
  const deckType =
    s.deckType && server?.deckTypes.includes(s.deckType) ? s.deckType : (server?.deckTypes[0] ?? '');
  const cube =
    s.draftCube && server?.draftCubes.includes(s.draftCube) ? s.draftCube : (server?.draftCubes[0] ?? null);
  const rounds = tournamentRounds(s, players);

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
      setError(problem);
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

  const poolPage = kind === 'cube' ? 'Cube' : kind ? 'Boosters' : 'Format';
  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? undefined : onClose())}
      title="New tournament"
      width="xl"
      footer={
        <>
          <ProfilesMenu
            saved={usePrefs.getState().tournamentProfiles}
            onLoad={loadSaved}
            onSave={(profile) => saveProfile(profile)}
          />
          <Button variant="primary" loading={busy} disabled={!type} onClick={() => void create()}>
            Create tournament
          </Button>
        </>
      }
    >
      {error ? (
        <div className="mb-4">
          <ErrorLine error={error} />
        </div>
      ) : null}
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
      <SettingsLayout
        label="New tournament sections"
        pages={[
          { id: 'tournament', label: 'Tournament', icon: Trophy },
          { id: 'pool', label: poolPage, icon: kind === 'cube' ? Box : kind ? Package : Layers },
          { id: 'seats', label: 'Seats', icon: Users },
          { id: 'match', label: 'Matches', icon: Timer },
          { id: 'join', label: 'Who may join', icon: ShieldCheck },
          { id: 'custom', label: 'Custom options', icon: SlidersHorizontal, badge: customCount(s) },
        ]}
        current={page}
        onSelect={setPage}
      >
        {page === 'tournament' ? (
          <>
            <Group>
              <Row
                label="Name"
                control={
                  <Input
                    aria-label="Name"
                    value={s.name}
                    onChange={(e) => set('name', e.target.value)}
                    className={WIDE}
                  />
                }
              />
              <Row
                label="Password"
                hint="Leave empty for an open tournament."
                control={
                  <Input
                    aria-label="Password"
                    value={s.password}
                    onChange={(e) => set('password', e.target.value)}
                    autoComplete="off"
                    className={WIDE}
                  />
                }
              />
            </Group>
            <Group title="Format">
              <Row
                label="Type"
                hint={type ? describe(type) : undefined}
                control={
                  <RowSelect
                    value={type?.name}
                    onChange={chooseType}
                    options={(server?.tournamentTypes ?? []).map((t) => ({ value: t.name, label: t.name }))}
                    placeholder="Loading…"
                    ariaLabel="Type"
                  />
                }
              />
              {type?.jumpstart && /.*Jumpstart.*Custom.*/.test(type.name) ? (
                <Row
                  label="Jumpstart packs"
                  hint={jumpstart?.name ?? 'A .txt file of the packs to deal from.'}
                  control={
                    <Button size="sm" onClick={() => jumpstartInput.current?.click()}>
                      <FileUp className="size-4" /> Choose file
                    </Button>
                  }
                />
              ) : null}
              <Row
                label="Players"
                control={
                  <Input
                    type="number"
                    aria-label="Players"
                    min={type?.minPlayers}
                    max={type?.maxPlayers}
                    value={players}
                    disabled={!type || type.minPlayers === type.maxPlayers}
                    onChange={(e) => set('players', Number(e.target.value) || 2)}
                    className={`tabular ${WIDE}`}
                  />
                }
              />
              {type && !type.elimination ? (
                <Row
                  label="Swiss rounds"
                  control={
                    <NumberInput
                      aria-label="Swiss rounds"
                      value={rounds}
                      min={2}
                      max={10}
                      onValue={(v) => set('rounds', v)}
                    />
                  }
                />
              ) : null}
            </Group>
          </>
        ) : page === 'pool' ? (
          kind ? (
            <>
              <Group>
                {kind === 'cube' ? (
                  <>
                    <Row
                      label="Draft cube"
                      control={
                        <RowSelect
                          value={cube ?? undefined}
                          onChange={(v) => set('draftCube', v)}
                          options={(server?.draftCubes ?? []).map((c) => ({ value: c, label: c }))}
                          ariaLabel="Draft cube"
                        />
                      }
                    />
                    {isCubeFromDeck(cube) ? (
                      <Row
                        label="Cube deck"
                        control={
                          <div className={WIDE}>
                            <DeckPicker
                              value={s.cubeDeck}
                              onChange={(v) => set('cubeDeck', v)}
                              ariaLabel="Cube deck"
                            />
                          </div>
                        }
                      />
                    ) : null}
                  </>
                ) : kind === 'random' ? (
                  <Row
                    label={`${randomPacks.length === setCodes.length ? 'Every set' : `${randomPacks.length} sets`} in the pool`}
                    hint={<span className="line-clamp-2">{randomPacks.join(' · ')}</span>}
                    control={
                      <Button size="sm" onClick={() => setChoosingSets(true)}>
                        Choose sets…
                      </Button>
                    }
                  />
                ) : (
                  packs.map((code, i) => (
                    <Row
                      key={i}
                      label={`Booster ${i + 1}`}
                      control={
                        <RowSelect
                          value={code}
                          // a booster's set is copied to every booster after it (packActionPerformed)
                          onChange={(v) =>
                            set(type!.draft ? 'packsDraft' : 'packsSealed', cascade(packs, i, v))
                          }
                          options={(server?.sets ?? []).map((x) => ({
                            value: x.code,
                            label: `${x.name} (${x.code})`,
                          }))}
                          ariaLabel={`Booster ${i + 1}`}
                        />
                      }
                    />
                  ))
                )}
              </Group>
              <Group title="Time">
                {type?.draft ? (
                  <Row
                    label="Pick timing"
                    control={
                      <RowSelect
                        value={s.draftTiming}
                        onChange={(v) => set('draftTiming', v)}
                        options={DRAFT_TIMINGS.map(([value, label]) => ({ value, label }))}
                        ariaLabel="Pick timing"
                      />
                    }
                  />
                ) : null}
                <Row
                  label="Deck building (minutes)"
                  control={
                    <NumberInput
                      aria-label="Deck building (minutes)"
                      value={s.constructionMinutes}
                      min={CONSTRUCTION_MIN}
                      max={CONSTRUCTION_MAX}
                      step={2}
                      onValue={(v) => set('constructionMinutes', v)}
                    />
                  }
                />
              </Group>
            </>
          ) : (
            <Group>
              <Row
                label="Game type"
                control={
                  <RowSelect
                    value={gameType?.name}
                    onChange={(v) => set('gameType', v)}
                    options={(server?.gameTypes ?? []).map((g) => ({ value: g.name, label: g.name }))}
                    ariaLabel="Game type"
                  />
                }
              />
              <Row
                label="Deck type"
                control={
                  <RowSelect
                    value={deckType || undefined}
                    onChange={(v) => set('deckType', v)}
                    options={(server?.deckTypes ?? []).map((d) => ({ value: d, label: d }))}
                    ariaLabel="Deck type"
                  />
                }
              />
            </Group>
          )
        ) : page === 'seats' ? (
          <Group>
            <Seat
              kind="you"
              label="You"
              name={username ?? ''}
              control={
                kind ? (
                  <span className="text-sm text-fg-muted">
                    Builds from the {kind === 'cube' ? 'cube' : 'boosters'}
                  </span>
                ) : (
                  <div className={WIDE}>
                    <DeckPicker value={s.deck} onChange={(v) => set('deck', v)} ariaLabel="Your deck" />
                  </div>
                )
              }
            />
            {seats.map((i) => {
              const seatType = seatTypes[i]!;
              const ai = seatType !== 'HUMAN';
              return (
                <Seat
                  key={i}
                  kind={ai ? 'ai' : 'open'}
                  label={ai ? `Player ${i + 2}` : `Player ${i + 2} · waits for someone to join`}
                  name={ai ? seatName(i) : 'Open seat'}
                  control={
                    <RowSelect
                      value={seatType}
                      // the seats below follow (playerActionPerformed)
                      onChange={(v: PlayerType) => set('seatTypes', cascade(seatTypes, i, v))}
                      options={types.map((t) => ({ value: t, label: PLAYER_TYPE_NAMES[t] ?? t }))}
                      ariaLabel={`Player ${i + 2} type`}
                    />
                  }
                  below={
                    ai ? (
                      <>
                        <SkillInput
                          value={s.seatSkills[i] ?? 2}
                          onChange={(v) => {
                            const skills = [...s.seatSkills];
                            skills[i] = v;
                            set('seatSkills', skills);
                          }}
                        />
                        {kind ? null : <span className="text-xs text-fg-muted">Plays your deck</span>}
                      </>
                    ) : null
                  }
                />
              );
            })}
          </Group>
        ) : page === 'match' ? (
          <MatchPage
            value={s}
            onChange={(patch) => setS((prev) => ({ ...prev, ...patch }))}
            clockHint="Each player's clock for a match."
            singleGame={s.singleGame}
            onSingleGame={(v) => set('singleGame', v)}
          />
        ) : page === 'join' ? (
          <JoinRulesPage value={s} onChange={(patch) => setS((prev) => ({ ...prev, ...patch }))} />
        ) : (
          <CustomOptionsPage value={s} onChange={(patch) => setS((prev) => ({ ...prev, ...patch }))} />
        )}
      </SettingsLayout>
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
    </Dialog>
  );
}

/** "Booster draft · 3 boosters · elimination" */
function describe(type: TournamentTypeView): string {
  return [
    type.limited ? (type.draft ? 'Draft' : 'Sealed') : 'Constructed',
    type.limited && !type.cubeBooster && type.numBoosters ? `${type.numBoosters} boosters` : null,
    type.cubeBooster ? 'cube' : null,
    type.random ? 'random sets' : type.richMan ? 'rich man' : type.reshuffled ? 'reshuffled' : null,
    type.elimination ? 'elimination' : 'Swiss',
  ]
    .filter(Boolean)
    .join(' · ');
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
