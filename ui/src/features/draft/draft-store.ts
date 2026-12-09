/**
 * The open drafts (DraftPanel, docs/spec/client-behavior.md §6). START_DRAFT opens one and joins it (the draft
 * starts once everyone has joined); DRAFT_INIT / DRAFT_PICK bring boosters, DRAFT_UPDATE the pack and pick
 * numbers, DRAFT_OVER closes it. The store exists from START_DRAFT on, so a booster that arrives before the screen
 * mounts is kept.
 */
import { playSound } from '@/state/sounds';
import { create } from 'zustand';
import { bridgeApi, session } from '@/bridge/client';
import type {
  DraftClientMessage,
  DraftPickSuggest,
  DraftPickView,
  DraftView,
  SimpleCardView,
} from '@/bridge/types';
import { useLobby } from '@/features/lobby/lobby-store';
import { tournamentOfTable } from '@/features/tournament/tournament-store';
import { useApp } from '@/state/app';
import { lookupPrinting, useCatalog } from '@/state/catalog';
import { usePrefs } from '@/state/prefs';
import { recordPatcher } from '@/state/records';
import { timeLeft } from '@/lib/time';
import { draftLogHeader, draftLogName, logOnBooster, logSetCode } from './draftLog';

export interface Draft {
  draftId: string;
  tableId: string;
  view: DraftView | null;
  packNo: number;
  pickNo: number;
  /** the booster on offer, in the server's order (empty while waiting) */
  booster: SimpleCardView[];
  suggests: DraftPickSuggest[];
  /** every card picked so far (hidden ones too) */
  picks: SimpleCardView[];
  /** the picks on show, in the order they first appeared (pickedCardsShown); hidden ones are left out */
  shown: string[];
  /** picks hidden by the player; sent with each pick, they start the deck building in the sideboard */
  hidden: string[];
  /** the card the server picks if time runs out */
  marked: string | null;
  message: string;
  /** the countdown: `timeout` seconds left at `timeoutAt` (0 = no limit) */
  timeout: number;
  timeoutAt: number;
  timeoutPickNo: number | null;
  /** a new booster ignores double clicks (picks) until then; single clicks still mark */
  protectedUntil: number;
  protectionPickNo: number | null;
  /** the newest booster shown, to drop re-sent and out-of-order ones */
  lastPack: number;
  lastPick: number;
}

export const useDrafts = create<{ drafts: Record<string, Draft> }>(() => ({ drafts: {} }));

const PROTECTION_MS = 1500;
const PROTECTION_TEST_MS = 100;

/** per-draft logging state: the file, whether the header is written, the last booster's names */
const logs = new Map<
  string,
  { file: string; header: boolean; previous: string[] | null; queue: Promise<void> }
>();

const patch = recordPatcher(useDrafts, 'drafts');

const values = (cards: Record<string, SimpleCardView> | null | undefined) => Object.values(cards ?? {});

/** START_DRAFT (MageFrame.showDraft): a new panel, joined to the draft; a refused join closes it */
export async function openDraft(tableId: string, draftId: string): Promise<void> {
  useDrafts.setState((s) => ({
    drafts: {
      ...s.drafts,
      [draftId]: {
        draftId,
        tableId,
        view: null,
        packNo: 0,
        pickNo: 0,
        booster: [],
        suggests: [],
        picks: [],
        shown: [],
        hidden: [],
        marked: null,
        message: 'Waiting start of the draft...',
        timeout: 0,
        timeoutAt: 0,
        timeoutPickNo: null,
        protectedUntil: 0,
        protectionPickNo: null,
        lastPack: 0,
        lastPick: 0,
      },
    },
  }));
  // card names for the boosters and the log
  void useCatalog.getState().load();
  if (!(await session<boolean>('joinDraft', draftId))) {
    closeDraft(draftId);
    return;
  }
  if (usePrefs.getState().draftLogAutoSave) {
    const file = draftLogName(draftId);
    logs.set(draftId, { file, header: false, previous: null, queue: Promise.resolve() });
    writeLog(draftId, '', true);
  }
}

/** DRAFT_INIT, DRAFT_PICK, DRAFT_UPDATE, DRAFT_OVER for an open draft */
export function onDraftCallback(method: string, draftId: string, data: unknown): void {
  if (!useDrafts.getState().drafts[draftId]) return;
  switch (method) {
    case 'DRAFT_INIT':
    case 'DRAFT_PICK': {
      const message = data as DraftClientMessage;
      loadBooster(draftId, message.draftView, message.draftPickView);
      return;
    }
    case 'DRAFT_UPDATE':
      updateDraft(draftId, (data as DraftClientMessage).draftView);
      return;
    case 'DRAFT_OVER':
      closeDraft(draftId);
      return;
  }
}

/** loadBooster (§6.3) */
export function loadBooster(
  draftId: string,
  view: DraftView,
  pickView: DraftPickView,
  now = Date.now(),
): void {
  const d = useDrafts.getState().drafts[draftId];
  if (!d) return;
  const pack = view.boosterNum;
  const pick = view.cardNum;
  // the server re-sends an unconfirmed booster every 2 s, and messages may cross: only a newer one is shown
  if (pack < d.lastPack || (pack === d.lastPack && pick <= d.lastPick)) return;
  const booster = values(pickView.booster);
  const picks = values(pickView.picks);
  const ids = new Set(booster.map((c) => c.id));

  logBooster(draftId, view.setCodes, pack, pick, booster, picks);

  // DraftGrid.loadBooster: a booster replacing one still on show (a timed-out pick) clicks
  if (booster.length && d.booster.length) playSound('draftSelect');
  const change: Partial<Draft> = {
    view: { ...(d.view ?? view), setCodes: view.setCodes },
    packNo: pack,
    pickNo: pick,
    booster,
    suggests: (pickView.pickSuggests ?? []).filter((s) => ids.has(s.cardId)),
    marked: null,
    message: 'Pick a card',
    ...picksArea(d, picks),
  };
  if (booster.length) {
    change.lastPack = pack;
    change.lastPick = pick;
  }
  // the countdown restarts for a new pick, and a re-send may only shorten it
  const newTimeout = pickView.timeout;
  if (pick !== d.timeoutPickNo || newTimeout < timeLeft(d, now)) {
    change.timeoutPickNo = pick;
    change.timeout = newTimeout;
    change.timeoutAt = now;
  }
  if (booster.length) {
    // confirm it, or the server keeps sending it
    void session('setBoosterLoaded', draftId).catch(() => undefined);
    if (pick !== d.protectionPickNo && now >= d.protectedUntil) {
      change.protectionPickNo = pick;
      change.protectedUntil = now + (useLobby.getState().testMode ? PROTECTION_TEST_MS : PROTECTION_MS);
    }
  }
  patch(draftId, change);
}

/** loadCardsToPickedCardsArea: picks not hidden join the shown ones; none ever leave that way */
function picksArea(d: Draft, picks: SimpleCardView[]): Pick<Draft, 'picks' | 'shown'> {
  const shown = [...d.shown];
  const have = new Set(shown);
  for (const card of picks) {
    if (!d.hidden.includes(card.id) && !have.has(card.id)) {
      shown.push(card.id);
      have.add(card.id);
    }
  }
  return { picks, shown };
}

/** updateDraft (DRAFT_UPDATE): the pack and pick numbers, the packs, the players; the log header once */
export function updateDraft(draftId: string, view: DraftView): void {
  patch(draftId, { view, packNo: view.boosterNum, pickNo: view.cardNum });
  const log = logs.get(draftId);
  if (log && !log.header) {
    log.header = true;
    writeLog(draftId, draftLogHeader(draftId, view.players ?? []));
  }
}

/** a single click: mark the card for the server's timeout pick (fire and forget) */
export function markCard(draftId: string, cardId: string): void {
  patch(draftId, { marked: cardId });
  void session('sendCardMark', draftId, cardId).catch(() => undefined);
}

/** a double click: pick it, with the hidden picks; during the click protection it only marks */
export async function pickCard(draftId: string, cardId: string, now = Date.now()): Promise<boolean> {
  const d = useDrafts.getState().drafts[draftId];
  if (!d || !d.booster.some((c) => c.id === cardId)) return false;
  if (now < d.protectedUntil) {
    markCard(draftId, cardId);
    return false;
  }
  playSound('draftSelect'); // on the double-click itself (DraftGrid)
  const result = await session<DraftPickView | null>('sendCardPick', draftId, cardId, d.hidden);
  if (!result) return false;
  patch(draftId, (cur) => ({
    ...picksArea(cur, values(result.picks)),
    booster: [],
    suggests: [],
    marked: null,
    message: 'Waiting for other players',
  }));
  return true;
}

/** Hide this card: it leaves the picks on show and goes with the next pick to the sideboard */
export function hideCard(draftId: string, cardId: string): void {
  patch(draftId, (d) =>
    d.hidden.includes(cardId)
      ? {}
      : { hidden: [...d.hidden, cardId], shown: d.shown.filter((id) => id !== cardId) },
  );
}

/** Show all hidden cards (F9) */
export function showHidden(draftId: string): void {
  patch(draftId, (d) => ({
    shown: [...d.shown, ...d.hidden.filter((id) => !d.shown.includes(id))],
    hidden: [],
  }));
}

/** Quit Tournament, after the confirm: a bot takes the seat */
export async function quitDraft(draftId: string): Promise<void> {
  await session('quitDraft', draftId);
  closeDraft(draftId);
}

/** DRAFT_OVER / quit / refused join (removeDraft): back to the tournament's panel if it is open */
export function closeDraft(draftId: string): void {
  const d = useDrafts.getState().drafts[draftId];
  useDrafts.setState((s) => {
    const { [draftId]: _gone, ...rest } = s.drafts;
    return { drafts: rest };
  });
  logs.delete(draftId);
  void bridgeApi('closeDraft', draftId).catch(() => undefined);
  const app = useApp.getState();
  if (app.route.screen !== 'draft' || app.route.draftId !== draftId) return;
  const tournament = tournamentOfTable(d?.tableId);
  app.navigate(
    tournament
      ? { screen: 'tournament', tournamentId: tournament.tournamentId, tableId: tournament.tableId }
      : { screen: 'lobby' },
  );
}

/** the connection is gone */
export function dropDrafts(): void {
  logs.clear();
  useDrafts.setState({ drafts: {} });
}

/* ------------------------------------------------------------------ log */

const nameOf = (card: SimpleCardView | undefined) =>
  card ? (lookupPrinting(card.expansionSetCode, card.cardNumber)?.name ?? null) : null;

function logBooster(
  draftId: string,
  setCodes: string[],
  packNo: number,
  pickNo: number,
  booster: SimpleCardView[],
  picks: SimpleCardView[],
): void {
  const log = logs.get(draftId);
  if (!log) return;
  // cards missing from the local database are left out, as the old client did
  const names = booster.map(nameOf).filter((n): n is string => n != null);
  const text = logOnBooster(
    log.previous,
    nameOf(picks.at(-1)),
    names,
    logSetCode(setCodes, packNo),
    packNo,
    pickNo,
  );
  log.previous = names;
  if (text) writeLog(draftId, text);
}

/** writes in order, one after another; a failed write is dropped like the old client's */
function writeLog(draftId: string, text: string, truncate = false): void {
  const log = logs.get(draftId);
  if (!log) return;
  log.queue = log.queue
    .then(() => bridgeApi('appendGameLog', log.file, text, truncate))
    .then(
      () => undefined,
      () => undefined,
    );
}
