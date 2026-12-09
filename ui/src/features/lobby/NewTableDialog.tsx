/**
 * New table (NewTableDialog, docs/spec/client-behavior.md §3.1): the match settings, the extra seats (open for
 * people, or an AI with its deck), the custom options, and the saved profiles. Create runs the old sequence: save the
 * "last" profile, create the table, seat the AIs, then join yourself with the table's password.
 */
import { useEffect, useState } from 'react';
import type { PlayerType } from '@/bridge/types';
import { ShieldCheck, SlidersHorizontal, Swords, Timer, Users } from 'lucide-react';
import { Button, Dialog, ErrorLine, Input } from '@/components/ui/primitives';
import { Group, Row, SettingsLayout } from '@/components/ui/settings';
import { DeckPicker } from '@/features/decks/DeckPicker';
import { useApp } from '@/state/app';
import { currentHost, usePrefs } from '@/state/prefs';
import { createTable } from './createTable';
import {
  CustomOptionsPage,
  JoinRulesPage,
  MatchPage,
  ProfilesMenu,
  RowSelect,
  Seat,
  SkillInput,
  WIDE,
} from './dialogParts';
import { useLobby } from './lobby-store';
import { tableChoices, type TableChoices } from './tableChoices';
import {
  ATTACKS,
  checkTable,
  customCount,
  loadProfile,
  PLAYER_TYPE_NAMES,
  playersFor,
  RANGES,
  seatName,
  seatType,
  type TableProfile,
  type TableSettings,
} from './tableSettings';

/** mounted while open, so every open starts from the "last" profile (onLoadSettings(0)) */
export function NewTableDialog({ onClose }: { onClose: () => void }) {
  const [server, setServer] = useState<TableChoices | null>(null);
  const [s, setS] = useState<TableSettings>(() => loadProfile(usePrefs.getState().tableProfiles.last));
  // never saved: they start at "attack multiple" / "range all" on every open
  const [range, setRange] = useState<'ONE' | 'TWO' | 'ALL'>('ALL');
  const [attack, setAttack] = useState<'MULTIPLE' | 'LEFT' | 'RIGHT'>('MULTIPLE');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [page, setPage] = useState<'table' | 'seats' | 'match' | 'join' | 'custom'>('table');

  useEffect(() => {
    void tableChoices()
      .then(setServer)
      .catch(() => setError('The server did not send its game types.'));
  }, []);

  const username = useApp((state) => state.username);
  const set = <K extends keyof TableSettings>(key: K, value: TableSettings[K]) =>
    setS((prev) => ({ ...prev, [key]: value }));
  const gameType = server?.gameTypes.find((g) => g.name === s.gameType) ?? server?.gameTypes[0];
  // a saved deck type the server no longer offers falls back to its first, like the old combo box
  const deckType =
    !server || server.deckTypes.includes(s.deckType) ? s.deckType : (server.deckTypes[0] ?? s.deckType);
  const players = playersFor(gameType, s.players);
  const seats = Array.from({ length: players - 1 }, (_, i) => i);
  const types = server?.playerTypes ?? ['HUMAN'];
  const seatTypes = seats.map((i) => seatType(s, i, types));
  const setSeat = (i: number, patch: { type?: PlayerType; skill?: number; deck?: string | null }) =>
    setS((prev) => {
      const next = {
        ...prev,
        seatTypes: [...prev.seatTypes],
        seatSkills: [...prev.seatSkills],
        seatDecks: [...prev.seatDecks],
      };
      if (patch.type) next.seatTypes[i] = patch.type;
      if (patch.skill !== undefined) next.seatSkills[i] = patch.skill;
      if (patch.deck !== undefined) next.seatDecks[i] = patch.deck;
      return next;
    });
  const multiplayer =
    gameType &&
    (gameType.minPlayers !== gameType.maxPlayers || gameType.useRange || gameType.useAttackOption);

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
      setError(problem);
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

  return (
    <Dialog
      open
      onOpenChange={(next) => (next ? undefined : onClose())}
      title="New table"
      width="xl"
      footer={
        <>
          <ProfilesMenu
            saved={usePrefs.getState().tableProfiles}
            onLoad={loadSaved}
            onSave={(profile) => saveProfile(profile)}
          />
          <Button variant="primary" loading={busy} disabled={!server} onClick={() => void create()}>
            Create table
          </Button>
        </>
      }
    >
      {error ? (
        <div className="mb-4">
          <ErrorLine error={error} />
        </div>
      ) : null}
      <SettingsLayout
        label="New table sections"
        pages={[
          { id: 'table', label: 'Table', icon: Swords },
          { id: 'seats', label: 'Seats', icon: Users },
          { id: 'match', label: 'Match', icon: Timer },
          { id: 'join', label: 'Who may join', icon: ShieldCheck },
          { id: 'custom', label: 'Custom options', icon: SlidersHorizontal, badge: customCount(s) },
        ]}
        current={page}
        onSelect={setPage}
      >
        {page === 'table' ? (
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
                hint="Leave empty for an open table."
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
            <Group title="Game">
              <Row
                label="Game type"
                control={
                  <RowSelect
                    value={gameType?.name}
                    onChange={(v) => set('gameType', v)}
                    options={(server?.gameTypes ?? []).map((g) => ({ value: g.name, label: g.name }))}
                    placeholder="Loading…"
                    ariaLabel="Game type"
                  />
                }
              />
              <Row
                label="Deck type"
                control={
                  <RowSelect
                    value={server ? deckType : undefined}
                    onChange={(v) => set('deckType', v)}
                    options={(server?.deckTypes ?? []).map((d) => ({ value: d, label: d }))}
                    placeholder="Loading…"
                    ariaLabel="Deck type"
                  />
                }
              />
              {multiplayer ? (
                <>
                  <Row
                    label="Players"
                    control={
                      <Input
                        type="number"
                        aria-label="Players"
                        min={gameType?.minPlayers}
                        max={gameType?.maxPlayers}
                        value={players}
                        disabled={gameType?.minPlayers === gameType?.maxPlayers}
                        onChange={(e) => set('players', Number(e.target.value) || 2)}
                        className={`tabular ${WIDE}`}
                      />
                    }
                  />
                  <Row
                    label="Range of influence"
                    control={
                      <RowSelect
                        value={range}
                        onChange={setRange}
                        disabled={!gameType?.useRange}
                        options={RANGES.map(([value, label]) => ({ value, label }))}
                        ariaLabel="Range of influence"
                      />
                    }
                  />
                  <Row
                    label="Attacks"
                    control={
                      <RowSelect
                        value={attack}
                        onChange={setAttack}
                        disabled={!gameType?.useAttackOption}
                        options={ATTACKS.map(([value, label]) => ({ value, label }))}
                        ariaLabel="Attacks"
                      />
                    }
                  />
                </>
              ) : null}
            </Group>
          </>
        ) : page === 'seats' ? (
          <Group>
            <Seat
              kind="you"
              label="You"
              name={username ?? ''}
              control={
                <div className={WIDE}>
                  <DeckPicker value={s.deck} onChange={(v) => set('deck', v)} ariaLabel="Your deck" />
                </div>
              }
            />
            {seats.map((i) => {
              const type = seatTypes[i]!;
              const ai = type !== 'HUMAN';
              return (
                <Seat
                  key={i}
                  kind={ai ? 'ai' : 'open'}
                  label={ai ? `Player ${i + 2}` : `Player ${i + 2} · waits for someone to join`}
                  name={ai ? seatName(i) : 'Open seat'}
                  control={
                    <RowSelect
                      value={type}
                      onChange={(v) => setSeat(i, { type: v })}
                      options={types.map((t) => ({ value: t, label: PLAYER_TYPE_NAMES[t] ?? t }))}
                      ariaLabel={`Player ${i + 2} type`}
                    />
                  }
                  below={
                    ai ? (
                      <>
                        <SkillInput value={s.seatSkills[i] ?? 2} onChange={(v) => setSeat(i, { skill: v })} />
                        <div className="min-w-0 flex-1">
                          <DeckPicker
                            value={s.seatDecks[i] ?? null}
                            onChange={(v) => setSeat(i, { deck: v })}
                            noneLabel={i ? "Same as the seat before's" : 'Same as your deck'}
                            ariaLabel={`Player ${i + 2} deck`}
                          />
                        </div>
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
            clockHint="Each player's clock for the match."
          />
        ) : page === 'join' ? (
          <JoinRulesPage value={s} onChange={(patch) => setS((prev) => ({ ...prev, ...patch }))} />
        ) : (
          <CustomOptionsPage value={s} onChange={(patch) => setS((prev) => ({ ...prev, ...patch }))} />
        )}
      </SettingsLayout>
    </Dialog>
  );
}
