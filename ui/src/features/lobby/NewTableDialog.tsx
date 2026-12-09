/**
 * New table (NewTableDialog, docs/spec/client-behavior.md §3.1): the match settings, the extra seats (open for
 * people, or an AI with its deck), the custom options, and the saved profiles. Create runs the old sequence: save the
 * "last" profile, create the table, seat the AIs, then join yourself with the table's password.
 */
import { useEffect, useState } from 'react';
import type { PlayerType } from '@/bridge/types';
import { Button, Dialog, ErrorLine, Field, Input, Select } from '@/components/ui/primitives';
import { DeckPicker } from '@/features/decks/DeckPicker';
import { useApp } from '@/state/app';
import { currentHost, usePrefs } from '@/state/prefs';
import { createTable } from './createTable';
import {
  CustomOptionsSection,
  JoinRulesSection,
  MatchSection,
  ProfilesMenu,
  Section,
  Seat,
  SkillInput,
} from './dialogParts';
import { useLobby } from './lobby-store';
import { tableChoices, type TableChoices } from './tableChoices';
import {
  ATTACKS,
  checkTable,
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
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" loading={busy} disabled={!server} onClick={() => void create()}>
            Create table
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <ErrorLine error={error} />

        <Section title="Table">
          <Field label="Name">
            <Input value={s.name} onChange={(e) => set('name', e.target.value)} />
          </Field>
          <Field label="Password" hint="Leave empty for an open table.">
            <Input value={s.password} onChange={(e) => set('password', e.target.value)} autoComplete="off" />
          </Field>
          <Field label="Game type">
            <Select
              value={gameType?.name}
              onChange={(v) => set('gameType', v)}
              options={(server?.gameTypes ?? []).map((g) => ({
                value: g.name,
                label: g.name,
              }))}
              placeholder="Loading…"
            />
          </Field>
          <Field label="Deck type">
            <Select
              value={server ? deckType : undefined}
              onChange={(v) => set('deckType', v)}
              options={(server?.deckTypes ?? []).map((d) => ({ value: d, label: d }))}
              placeholder="Loading…"
            />
          </Field>
          {multiplayer ? (
            <div className="col-span-2 grid grid-cols-3 gap-4">
              <Field
                label="Players"
                hint={gameType ? `${gameType.minPlayers}–${gameType.maxPlayers}` : undefined}
              >
                <Input
                  type="number"
                  min={gameType?.minPlayers}
                  max={gameType?.maxPlayers}
                  value={players}
                  disabled={gameType?.minPlayers === gameType?.maxPlayers}
                  onChange={(e) => set('players', Number(e.target.value) || 2)}
                />
              </Field>
              <Field label="Range of influence">
                <Select
                  value={range}
                  onChange={setRange}
                  disabled={!gameType?.useRange}
                  options={RANGES.map(([value, label]) => ({ value, label }))}
                />
              </Field>
              <Field label="Attacks">
                <Select
                  value={attack}
                  onChange={setAttack}
                  disabled={!gameType?.useAttackOption}
                  options={ATTACKS.map(([value, label]) => ({ value, label }))}
                />
              </Field>
            </div>
          ) : null}
        </Section>

        <Section title="Seats">
          <div className="col-span-2 flex flex-col gap-2">
            <Seat label="You" name={username ?? ''}>
              <DeckPicker value={s.deck} onChange={(v) => set('deck', v)} ariaLabel="Your deck" />
            </Seat>
            {seats.map((i) => {
              const type = seatTypes[i]!;
              const ai = type !== 'HUMAN';
              return (
                <Seat
                  key={i}
                  label={`Player ${i + 2}`}
                  name={ai ? seatName(i) : 'Open seat'}
                  type={
                    <div className="w-56 shrink-0">
                      <Select
                        value={type}
                        onChange={(v) => setSeat(i, { type: v })}
                        options={types.map((t) => ({ value: t, label: PLAYER_TYPE_NAMES[t] ?? t }))}
                        ariaLabel={`Player ${i + 2} type`}
                      />
                    </div>
                  }
                >
                  {ai ? (
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <SkillInput value={s.seatSkills[i] ?? 2} onChange={(v) => setSeat(i, { skill: v })} />
                      <div className="min-w-0 flex-1">
                        <DeckPicker
                          value={s.seatDecks[i] ?? null}
                          onChange={(v) => setSeat(i, { deck: v })}
                          noneLabel={i ? "Same as the seat before's" : 'Same as your deck'}
                          ariaLabel={`Player ${i + 2} deck`}
                        />
                      </div>
                    </div>
                  ) : (
                    <span className="text-sm text-fg-muted">Waits for someone to join</span>
                  )}
                </Seat>
              );
            })}
          </div>
        </Section>

        <MatchSection
          title="Match"
          value={s}
          onChange={(patch) => setS((prev) => ({ ...prev, ...patch }))}
          clockHint="Each player's clock for the match."
        />

        <JoinRulesSection value={s} onChange={(patch) => setS((prev) => ({ ...prev, ...patch }))} />

        <CustomOptionsSection value={s} onChange={(patch) => setS((prev) => ({ ...prev, ...patch }))} />
      </div>
    </Dialog>
  );
}
