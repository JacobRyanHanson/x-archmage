/**
 * Remembered answers: a prompt answered with "Remember" on is answered the same way, from then on in that game,
 * whenever the game asks it again (an upkeep trigger's "you may", the target a trigger always takes, a mode, a colour,
 * an amount, the order of cards put back on the library).
 *
 * Yes/no questions and the order of triggered abilities use XMage's own auto-answers (REQUEST_AUTO_ANSWER_*,
 * TRIGGER_AUTO_ORDER_*), which every server has: the server answers them itself. Every other prompt has none, so the
 * client answers it here as soon as it arrives, sending what a click would have sent; a prompt whose remembered answer
 * is no longer possible (the target left, the option isn't offered) is shown as usual.
 */
import { create } from 'zustand';
import type { PlayerView } from '@/bridge/types';
import { plainText } from '@/components/mtg/markup';
import { sentenceCase } from '@/lib/text';
import { useGames, type GameDialog, type GameSession } from '@/state/games';
import { playerAction, sendBoolean, sendInteger, sendString, sendUUID } from './actions';
import { findCard, promptButtons } from './model';
import { loneMode, notePick, parseOption } from './modePicks';

export type RememberKind =
  'yesno' | 'triggerOrder' | 'order' | 'target' | 'ability' | 'choice' | 'amount' | 'split';

/** what a remembered prompt is, to find it again: the kind, the question and what it is about */
export interface PromptKey {
  key: string;
  kind: RememberKind;
  /** the question, as text */
  question: string;
  /** the card or ability it is about (the prompt's second line), if the server named one */
  about: string | null;
}

type Method = 'sendPlayerUUID' | 'sendPlayerBoolean' | 'sendPlayerInteger' | 'sendPlayerString';

export interface Rule extends PromptKey {
  /** what is sent: a click's own message */
  method: Method;
  value: unknown;
  /** an ability or mode: its text, as its id changes from one time to the next */
  text: string | null;
  /** the answer, as the list of remembered answers shows it */
  label: string;
  /** a yes/no or trigger order rule: the server's own setting, re-sent when another is forgotten */
  server?: { action: Parameters<typeof playerAction>[1]; data: Parameters<typeof playerAction>[2] };
}

interface RememberState {
  /** gameId → its remembered answers, in the order they were made */
  rules: Record<string, Rule[]>;
  /** gameId → the prompt key "Remember" is switched on for (it stays on for the prompts that follow straight after) */
  armed: Record<string, string | null>;
  arm: (gameId: string, key: string | null) => void;
  add: (gameId: string, rule: Rule) => void;
  forget: (gameId: string, key: string) => void;
  /** forget every rule of a kind (the trigger order menu's reset) */
  forgetKind: (gameId: string, kind: RememberKind) => void;
  forgetAll: (gameId: string) => void;
}

/** the kinds the server answers itself, and its reset of all of that kind (it has no reset of one) */
const RESET: Partial<Record<RememberKind, 'REQUEST_AUTO_ANSWER_RESET_ALL' | 'TRIGGER_AUTO_ORDER_RESET_ALL'>> =
  {
    yesno: 'REQUEST_AUTO_ANSWER_RESET_ALL',
    triggerOrder: 'TRIGGER_AUTO_ORDER_RESET_ALL',
  };

export const useRemember = create<RememberState>((set, get) => ({
  rules: {},
  armed: {},
  arm: (gameId, key) => set((s) => ({ armed: { ...s.armed, [gameId]: key } })),
  add: (gameId, rule) =>
    set((s) => ({
      rules: { ...s.rules, [gameId]: [...(s.rules[gameId] ?? []).filter((r) => r.key !== rule.key), rule] },
    })),
  forget: (gameId, key) => {
    const all = get().rules[gameId] ?? [];
    const gone = all.find((r) => r.key === key);
    const rest = all.filter((r) => r.key !== key);
    set((s) => ({ rules: { ...s.rules, [gameId]: rest } }));
    // the server only resets all of a kind: reset it and send the others again
    const reset = gone && RESET[gone.kind];
    if (!reset) return;
    playerAction(gameId, reset);
    for (const r of rest)
      if (r.kind === gone.kind && r.server) playerAction(gameId, r.server.action, r.server.data);
  },
  forgetKind: (gameId, kind) => {
    set((s) => ({ rules: { ...s.rules, [gameId]: (s.rules[gameId] ?? []).filter((r) => r.kind !== kind) } }));
    const reset = RESET[kind];
    if (reset) playerAction(gameId, reset);
  },
  forgetAll: (gameId) => {
    const kinds = new Set((get().rules[gameId] ?? []).map((r) => r.kind));
    set((s) => ({ rules: { ...s.rules, [gameId]: [] } }));
    for (const kind of kinds) {
      const reset = RESET[kind];
      if (reset) playerAction(gameId, reset);
    }
    // any replacement effect order the server keeps itself (its own switch, as the old client set it)
    playerAction(gameId, 'RESET_AUTO_SELECT_REPLACEMENT_EFFECTS');
  },
}));

type ServerAction = NonNullable<Rule['server']>;

/**
 * One of the server's own auto-answers set from a menu (the trigger order's right-click): sent, and listed with the
 * rest so it can be forgotten on its own.
 */
export function rememberServer(
  gameId: string,
  action: ServerAction['action'],
  data: ServerAction['data'],
  /** the ability (trigger order) or the question (yes/no, whatever asks it) */
  subject: string,
  label: string,
): void {
  playerAction(gameId, action, data);
  const kind: RememberKind = action.startsWith('TRIGGER_AUTO_ORDER') ? 'triggerOrder' : 'yesno';
  useRemember.getState().add(gameId, {
    key: `${kind}-menu|${action}|${JSON.stringify(data)}`,
    kind,
    question: kind === 'triggerOrder' ? 'Order on the stack' : norm(subject),
    about: kind === 'triggerOrder' ? norm(subject) : null,
    method: 'sendPlayerBoolean',
    value: null,
    text: null,
    label,
    server: { action, data },
  });
}

/* ------------------------------------------------------------ what a prompt is */

/** text to compare: no markup, no object ids, no running counts ("(selected 1 of 2)" stays: each pick is its own) */
const norm = (text: string | null | undefined) =>
  plainText(text ?? '')
    .replace(/\s*\[[0-9a-f]{3,}\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

/** an ability's or mode's text without its number and how often it is chosen so far */
export const optionText = (text: string) => norm(parseOption(text).text);

const ORDER = /ORDER to put on the (TOP|BOTTOM)/i;
const TRIGGER_ORDER = /^Pick triggered ability/i;

/** a list choice's options: the key sent, the text shown */
function choiceRows(
  choice: Extract<GameDialog, { kind: 'choice' }>['choice'],
): { key: string; value: string }[] {
  const keyed = Object.entries(choice.keyChoices ?? {});
  return keyed.length
    ? keyed.map(([key, value]) => ({ key, value }))
    : (choice.choices ?? []).map((value) => ({ key: value, value }));
}

/**
 * A replacement effect order's own "Remember answer" switch (HumanPlayer's replacementEffectChoice): the Remember
 * switch stands in for it, so these are listed with the rest and forgotten one at a time.
 */
export const isServerRemember = (choice: Extract<GameDialog, { kind: 'choice' }>['choice']) =>
  !!choice.specialEnabled && /remember/i.test(choice.specialText ?? '');

/** The prompt in front of the player that a remembered answer can stand for, or null (priority, mana, combat, piles…). */
// a prompt's key, worked out once per session object (the store's sessions are replaced, never changed): the
// prompt bar, the banner and the auto-answer each ask for it on every update
const keys = new WeakMap<GameSession, PromptKey | null>();

export function promptKey(s: GameSession): PromptKey | null {
  if (keys.has(s)) return keys.get(s)!;
  const key = keyOf(s);
  keys.set(s, key);
  return key;
}

function keyOf(s: GameSession): PromptKey | null {
  if (s.mode !== 'play') return null;
  const d = s.dialog;
  const f = s.feedback;
  const make = (kind: RememberKind, question: string, about: string | null, extra = '') => {
    const q = norm(question);
    const a = norm(about);
    return { key: [kind, q, a, extra].join('|'), kind, question: q, about: a || null };
  };
  if (d && d.kind !== 'targetCards') {
    switch (d.kind) {
      case 'ability': {
        const [q, about] = d.message.split(/<br\s*\/?>/i);
        return make('ability', q ?? '', about ?? null);
      }
      case 'choice':
        // the options are part of what is asked: the replacement effects to order are the same question each time, and
        // which effects they are tells one time from another
        return make(
          'choice',
          d.choice.message ?? '',
          d.choice.subMessage ?? null,
          choiceRows(d.choice)
            .map((r) => norm(r.value))
            .sort()
            .join(','),
        );
      case 'amount':
        return make('amount', d.message, null, `${d.min}-${d.max}`);
      case 'multiAmount': {
        const title = typeof d.options.title === 'string' ? d.options.title : '';
        const header = typeof d.options.header === 'string' ? d.options.header : null;
        return make('split', title, header, d.messages.map((m) => norm(m.message)).join(','));
      }
      case 'pile':
        return null; // two new piles every time
    }
  }
  if (!f || f.answered) return null;
  const about = typeof f.options?.secondMessage === 'string' ? f.options.secondMessage : null;
  if (f.mode === 'QUESTION') {
    // only a card's ability asks again (the server's auto-answers need its id): not the mulligan, nor who plays first
    if (typeof f.options?.originalId !== 'string') return null;
    const text = typeof f.options?.autoAnswerMessage === 'string' ? f.options.autoAnswerMessage : f.message;
    return make('yesno', text, about);
  }
  // a target to pick (GAME_TARGET: the only prompt that sets targets)
  if ((f.mode === 'INFORM' || f.mode === 'CANCEL') && s.targets) {
    if (TRIGGER_ORDER.test(plainText(f.message))) return make('triggerOrder', f.message, about);
    if (ORDER.test(plainText(f.message))) return make('order', f.message, about);
    return make('target', f.message, about);
  }
  return null;
}

/* ------------------------------------------------------------ remembering an answer */

const me = (s: GameSession): PlayerView | null =>
  s.game?.players.find((p) => p.playerId === s.playerId) ?? null;

/** a target's name: a player, a card on offer, or anything in the game (findCard) */
function nameOf(s: GameSession, id: string): string {
  const player = s.game?.players.find((p) => p.playerId === id);
  const card = s.dialog?.kind === 'targetCards' ? s.dialog.cards[id] : undefined;
  return player?.name ?? card?.name ?? findCard(s.game, id)?.name ?? 'that';
}

/** what the answer reads as in the list of remembered answers, and the option's text where ids change */
function describe(
  s: GameSession,
  k: PromptKey,
  method: Method,
  value: unknown,
): { label: string; text: string | null } {
  const d = s.dialog;
  if (method === 'sendPlayerBoolean')
    return { label: value ? 'Yes' : k.kind === 'target' ? 'Done' : 'No', text: null };
  if (method === 'sendPlayerInteger') return { label: String(value), text: null };
  if (method === 'sendPlayerString') {
    if (value == null) return { label: 'Cancel', text: null };
    if (d?.kind === 'choice') {
      const key = String(value).replace(/^#/, '');
      const text = choiceRows(d.choice).find((r) => r.key === key)?.value ?? key;
      return { label: plainText(text), text: norm(text) };
    }
    return { label: String(value).split(' ').join(' · '), text: null };
  }
  if (d?.kind === 'ability') {
    const option = d.choices.find(([id]) => id === value);
    const text = option ? optionText(option[1]) : null;
    return { label: text ?? 'Done', text };
  }
  return { label: value == null ? 'Done' : nameOf(s, String(value)), text: null };
}

/**
 * An answer the player just sent (actions.send): with "Remember" on for the prompt it answers, it becomes the answer
 * to that prompt from now on. Yes/no and trigger order go to the server as its own auto-answers first.
 */
export function recordAnswer(gameId: string, method: string, value: unknown): void {
  const armed = useRemember.getState().armed[gameId];
  if (!armed) return;
  const s = useGames.getState().games[gameId];
  const k = s ? promptKey(s) : null;
  if (!s || !k || k.key !== armed) return;
  if (
    method !== 'sendPlayerUUID' &&
    method !== 'sendPlayerBoolean' &&
    method !== 'sendPlayerInteger' &&
    method !== 'sendPlayerString'
  )
    return;
  if (k.kind === 'order') return; // the order is kept as shown (keepOrder), not one card
  let server: Rule['server'];
  if (k.kind === 'yesno' && method === 'sendPlayerBoolean') {
    // a yes/no has a Remember only when a card's ability asks it (promptKey): its id is there
    const yes = value === true;
    server = {
      action: yes ? 'REQUEST_AUTO_ANSWER_ID_YES' : 'REQUEST_AUTO_ANSWER_ID_NO',
      data: { string: `${String(s.feedback?.options?.originalId)}#${k.question}` },
    };
  } else if (k.kind === 'triggerOrder') {
    if (method !== 'sendPlayerUUID' || typeof value !== 'string') return;
    server = { action: 'TRIGGER_AUTO_ORDER_ABILITY_FIRST', data: { uuid: value } };
  }
  if ((k.kind === 'yesno' || k.kind === 'triggerOrder') && !server) return;
  if (server) playerAction(gameId, server.action, server.data);
  const { label, text } = describe(s, k, method, value);
  useRemember.getState().add(gameId, {
    ...k,
    method,
    value,
    text,
    label: k.kind === 'triggerOrder' ? `${label} first` : label,
    server,
  });
}

/** "Remember" switched on at a card-order prompt: keep the cards in the order shown, now and from now on */
export function keepOrder(gameId: string): void {
  const s = useGames.getState().games[gameId];
  const k = s ? promptKey(s) : null;
  if (!s || !k || k.kind !== 'order') return;
  useRemember
    .getState()
    .add(gameId, { ...k, method: 'sendPlayerUUID', value: null, text: null, label: 'In the order shown' });
  autoAnswer(gameId);
}

/* ------------------------------------------------------------ answering for the player */

/** the card that keeps the order shown: on top, the first shown is chosen last; to the bottom, first */
function orderPick(s: GameSession): string | null {
  if (s.dialog?.kind !== 'targetCards') return null;
  const ids = Object.keys(s.dialog.cards).filter((id) => !s.targets?.length || s.targets.includes(id));
  if (!ids.length) return null;
  const top = /TOP/i.test(ORDER.exec(plainText(s.feedback?.message ?? ''))?.[1] ?? '');
  return top ? ids[ids.length - 1]! : ids[0]!;
}

/** what the rule sends at this prompt, or null when it no longer fits (the target is gone, the option not offered) */
export function replyFor(s: GameSession, rule: Rule): { method: Method; value: unknown } | null {
  const d = s.dialog;
  if (rule.kind === 'order') {
    const id = orderPick(s);
    return id ? { method: 'sendPlayerUUID', value: id } : null;
  }
  switch (rule.method) {
    case 'sendPlayerUUID': {
      if (d?.kind === 'ability') {
        const hit = d.choices.find(
          ([id, text]) => id === rule.value || (rule.text != null && optionText(text) === rule.text),
        );
        return hit ? { method: rule.method, value: hit[0] } : null;
      }
      const id = rule.value;
      if (typeof id !== 'string') return null;
      const offered = s.targets?.includes(id) || (d?.kind === 'targetCards' && id in d.cards);
      return offered ? { method: rule.method, value: id } : null;
    }
    case 'sendPlayerBoolean': {
      if (d?.kind === 'ability') return null;
      const buttons = s.feedback ? promptButtons(s, s.feedback, me(s)) : null;
      const there = rule.value ? buttons?.left : buttons?.right;
      return there ? { method: rule.method, value: rule.value } : null;
    }
    case 'sendPlayerInteger':
      return d?.kind === 'amount' &&
        typeof rule.value === 'number' &&
        rule.value >= d.min &&
        rule.value <= d.max
        ? { method: rule.method, value: rule.value }
        : null;
    case 'sendPlayerString': {
      if (d?.kind === 'choice') {
        if (rule.value == null) return d.choice.required ? null : { method: rule.method, value: null };
        // the same key, or (its key new this time, as a replacement effect's) the same text
        const key = String(rule.value).replace(/^#/, '');
        const rows = choiceRows(d.choice);
        const hit =
          rows.find((r) => r.key === key) ??
          rows.find((r) => rule.text != null && norm(r.value) === rule.text);
        return hit
          ? { method: rule.method, value: String(rule.value).startsWith('#') ? `#${hit.key}` : hit.key }
          : null;
      }
      if (d?.kind === 'multiAmount' && typeof rule.value === 'string') {
        const values = rule.value.split(' ').map(Number);
        const total = values.reduce((a, b) => a + b, 0);
        const ok =
          values.length === d.messages.length &&
          values.every((v, i) => v >= d.messages[i]!.min && v <= d.messages[i]!.max) &&
          total >= d.min &&
          total <= d.max;
        return ok ? { method: rule.method, value: rule.value } : null;
      }
      return null;
    }
  }
}

/** sends a remembered answer as the click would have */
function send(gameId: string, method: Method, value: unknown) {
  if (method === 'sendPlayerUUID') sendUUID(gameId, value as string | null);
  else if (method === 'sendPlayerBoolean') sendBoolean(gameId, value as boolean);
  else if (method === 'sendPlayerInteger') sendInteger(gameId, value as number);
  else sendString(gameId, value as string | null);
}

/** the last prompt each game was looked at for (so one prompt is answered once) and the last one answered for it */
const seen: Record<string, { feedback?: number; dialog?: number }> = {};
const lastAuto: Record<string, string> = {};

/**
 * A prompt just arrived: answer it as remembered, if there is a rule for it that still fits. The answer reads in the
 * prompt bar ("Remembered: …") until the game moves on. The same prompt answered twice running with the same choices
 * means the answer did nothing: it is shown instead, so a remembered answer can never loop.
 */
export function autoAnswer(gameId: string): void {
  const s = useGames.getState().games[gameId];
  if (!s) return;
  // a modal spell's one mode left to choose (no Done to stop at): chosen without asking
  const lone = loneMode(s.dialog);
  if (lone) {
    // the same choice asked again straight after: the pick did nothing, so it is shown instead (never a loop)
    const signature = `mode#${lone.about}#${lone.selected}#${lone.id}`;
    if (lastAuto[gameId] === signature) return;
    lastAuto[gameId] = signature;
    notePick(lone.selected, lone.about, lone.mode);
    useGames.getState().answeredFor(gameId, `Only mode left: ${sentenceCase(lone.mode.text)}`);
    sendUUID(gameId, lone.id);
    return;
  }
  const k = promptKey(s);
  const armed = useRemember.getState().armed[gameId];
  // "Remember" stays on for the prompts that follow straight after (the next pick of the same spell's targets)
  if (armed && (!k || k.key !== armed)) {
    if (k && armed.split('|')[0] === k.kind && sameSource(armed, k.key))
      useRemember.getState().arm(gameId, k.key);
    else useRemember.getState().arm(gameId, null);
  }
  const rule =
    k && k.kind !== 'yesno' && k.kind !== 'triggerOrder' // the server answers these itself
      ? (useRemember.getState().rules[gameId] ?? []).find((r) => r.key === k.key)
      : undefined;
  const reply = rule ? replyFor(s, rule) : null;
  // any other prompt in between: the next one is a new time of asking
  if (!k || !rule || !reply) {
    delete lastAuto[gameId];
    return;
  }
  const signature =
    `${s.game?.turn ?? ''}/${s.game?.step ?? ''}#` +
    `${k.key}#${(s.targets ?? []).join(',')}#${s.dialog && 'cards' in s.dialog ? Object.keys(s.dialog.cards).join(',') : ''}#${JSON.stringify(reply.value)}`;
  if (lastAuto[gameId] === signature) return;
  lastAuto[gameId] = signature;
  const label =
    rule.kind === 'order' ? `${nameOf(s, String(reply.value))} (keeping the order shown)` : rule.label;
  useGames.getState().answeredFor(gameId, `Remembered: ${label}`);
  send(gameId, reply.method, reply.value);
}

/** two prompt keys about the same card or ability */
function sameSource(a: string, b: string): boolean {
  return a.split('|')[2] === b.split('|')[2] && a.split('|')[2] !== '';
}

/** each new prompt, once: answer it if it is remembered (a prompt answered or put away is not a new one) */
useGames.subscribe((state) => {
  for (const [gameId, s] of Object.entries(state.games)) {
    const last = (seen[gameId] ??= {});
    const dialog = s.dialog && s.dialog.messageId !== last.dialog;
    const feedback = s.feedback && !s.feedback.answered && s.feedback.messageId !== last.feedback;
    if (s.dialog) last.dialog = s.dialog.messageId;
    if (s.feedback) last.feedback = s.feedback.messageId;
    if (dialog || feedback) autoAnswer(gameId);
  }
});
