/**
 * The old client's sounds (AudioManager, docs/spec/client-behavior.md §9 and the game spec): the same files,
 * the same four groups, each switchable in Preferences. Playing never throws; a browser that blocks sound until
 * the first click just stays quiet until then.
 */
import { useEffect, useRef } from 'react';
import { usePrefs, type SoundGroups } from './prefs';

const CLIPS = {
  attack: ['OnAttack', 'game'],
  block: ['OnBlock', 'game'],
  tap: ['OnTapPermanent', 'game'],
  summon: ['OnSummon', 'game'],
  died: ['OnSummon-', 'game'],
  addArtifact: ['OnAddArtifact', 'game'],
  addPermanent: ['OnAddPermanent', 'game'],
  feedbackNeeded: ['FeedbackNeeded', 'game'],
  won: ['OnPlayerWon', 'game'],
  lost: ['OnPlayerLost', 'game'],
  buttonCancel: ['OnButtonCancel', 'skip'],
  skip: ['OnSkipButton', 'skip'],
  skipCancel: ['OnSkipButtonCancel', 'skip'],
  draftSelect: ['OnDraftSelect', 'draft'],
  countdown: ['OnCountdown1', 'draft'],
  gameStarted: ['OnGameStart', 'other'],
  gameCanStart: ['GameCanStart', 'other'],
  playerJoined: ['OnPlayerJoined', 'other'],
  playerLeft: ['OnPlayerLeft', 'other'],
  playerQuitTournament: ['OnPlayerQuitTournament', 'other'],
  playerSubmittedDeck: ['OnPlayerSubmittedDeck', 'other'],
  playerWhispered: ['OnPlayerWhispered', 'other'],
  tournamentStarted: ['OnTournamentStart', 'other'],
} as const satisfies Record<string, readonly [string, keyof SoundGroups]>;

export type Sound = keyof typeof CLIPS;

const loaded = new Map<Sound, HTMLAudioElement>();

/** test hook: what would have played */
export const played: Sound[] = [];

export function playSound(sound: Sound): void {
  const [file, group] = CLIPS[sound];
  const prefs = usePrefs.getState();
  if (!prefs.sounds[group]) return;
  played.push(sound);
  if (played.length > 50) played.shift();
  if (typeof Audio === 'undefined') return;
  try {
    let base = loaded.get(sound);
    if (!base) {
      base = new Audio(`${import.meta.env.BASE_URL}sounds/${encodeURIComponent(file)}.wav`);
      base.preload = 'auto';
      loaded.set(sound, base);
    }
    // a copy per play, so the same sound can overlap itself as the old line pool allowed
    const clip = base.cloneNode() as HTMLAudioElement;
    clip.volume = prefs.soundVolume;
    void clip.play().catch(() => undefined);
  } catch {
    // no audio device, or the browser refused: stay quiet
  }
}

/** Sounds from the old client's "chat message" callback (CallbackClientImpl :176-191), by soundToPlay. */
export const CHAT_SOUNDS: Record<string, Sound> = {
  PlayerLeft: 'playerLeft',
  PlayerQuitTournament: 'playerQuitTournament',
  PlayerSubmittedDeck: 'playerSubmittedDeck',
  PlayerWhispered: 'playerWhispered',
};

/** The countdown warning, once, as `left` reaches `at` (the draft's 6 s with cards to pick, sideboarding's 60 s). */
export function useCountdownSound(left: number, at: number, enabled = true): void {
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (enabled && left === at && last.current !== at) playSound('countdown');
    last.current = left;
  }, [left, at, enabled]);
}
