/**
 * Pure derivations from the last game message: highlighting (§6.1), seating (§8), battlefield rows and the
 * prompt's buttons (§5). Nothing here decides game rules; everything comes from what the server sent.
 */
import { plural } from '@/lib/text';
import type {
  CardView,
  CardsView,
  GameView,
  PermanentView,
  PlayableObjectStats,
  PlayerView,
  SimpleCardView,
  Zone,
} from '@/bridge/types';
import type { Feedback, GameSession } from '@/state/games';

export type ZoneName = Zone;

export interface Marks {
  /** yellow: the server will accept this id for the current target */
  choosable: boolean;
  /** green: already chosen */
  selected: boolean;
  /** gold ring: the server says it can be played/activated now */
  playable: boolean;
  /** count badge: non-basic abilities available (getPlayableImportantAmount) */
  important: number;
  /** red: possible attacker / blocker in this declare step */
  combat: boolean;
}

export const NO_MARKS: Marks = {
  choosable: false,
  selected: false,
  playable: false,
  important: 0,
  combat: false,
};

export interface Highlighting {
  /**
   * `zone` 'ALL' is a window the old client didn't zone-filter (revealed, companion, looked-at; §6.1);
   * `playableOnly` drops choosable/selected, as for looked-at windows
   */
  marks: (id: string, zone: ZoneName, playableOnly?: boolean) => Marks;
  playerTarget: (playerId: string) => 'selected' | 'choosable' | null;
  /** zone counters light up when they hold something playable or targetable (PlayerPanelExt.isCardsPlayable) */
  zoneHasAction: (cards: CardsView | null | undefined) => boolean;
}

function stringSet(value: unknown): Set<string> {
  return new Set(Array.isArray(value) ? value.map(String) : []);
}

function playableCount(stats: PlayableObjectStats | undefined, important: boolean): number {
  if (!stats) return 0;
  if (important) return stats.other?.length ?? 0;
  return (
    (stats.basicManaAbilities?.length ?? 0) +
    (stats.basicPlayAbilities?.length ?? 0) +
    (stats.basicCastAbilities?.length ?? 0) +
    (stats.other?.length ?? 0)
  );
}

/** Highlighting reads only these parts of the session (a new prompt or chat line alone changes none of it). */
export function highlighting(
  session: Pick<GameSession, 'game' | 'options' | 'targets' | 'showPlayable'>,
): Highlighting {
  const options = session.options ?? {};
  const zone = (options.targetZone as ZoneName | null | undefined) ?? 'ALL';
  const chosen = stringSet(options.chosenTargets);
  const selectable = new Set(session.targets ?? []);
  const playableAll = session.game?.canPlayObjects?.objects ?? {};
  const playable = session.showPlayable ? playableAll : {};
  const attackers = stringSet(options.possibleAttackers);
  const blockers = stringSet(options.possibleBlockers);

  return {
    marks: (id, objectZone, playableOnly = false) => {
      const inZone = zone === 'ALL' || objectZone === 'ALL' || zone === objectZone;
      const stats = inZone ? playable[id] : undefined;
      return {
        choosable: !playableOnly && inZone && selectable.has(id),
        selected: !playableOnly && inZone && chosen.has(id),
        playable: playableCount(stats, false) > 0,
        important: playableCount(stats, true),
        combat: objectZone === 'BATTLEFIELD' && (attackers.has(id) || blockers.has(id)),
      };
    },
    playerTarget: (playerId) =>
      chosen.has(playerId) ? 'selected' : selectable.has(playerId) ? 'choosable' : null,
    zoneHasAction: (cards) =>
      Object.keys(cards ?? {}).some((id) => playableCount(playableAll[id], false) > 0 || selectable.has(id)),
  };
}

/** Own player first (bottom), the others clockwise in server order (§8.1); watchers see the first player at the bottom. */
export function seating(
  game: GameView,
  playerId: string | null,
): { me: PlayerView | null; others: PlayerView[] } {
  const players = game.players ?? [];
  const index = playerId ? players.findIndex((p) => p.playerId === playerId) : 0;
  if (index < 0) return { me: null, others: players };
  const rotated = [...players.slice(index), ...players.slice(0, index)];
  return { me: rotated[0] ?? null, others: rotated.slice(1) };
}

export interface BattlefieldRows {
  creatures: PermanentGroup[];
  lands: PermanentGroup[];
  other: PermanentGroup[];
}

/** One or more identical permanents shown as a single stack (Arena-style land stacking); clicks hit `top`. */
export interface PermanentGroup {
  key: string;
  top: PermanentView;
  members: PermanentView[];
  attachments: PermanentView[];
  /** the "+N" tile standing for the cards a board filter hides (boardFilters), not a permanent */
  hidden?: HiddenCards;
}

/** what a board filter hides: how many cards, and of which kinds ("3 lands") */
export interface HiddenCards {
  count: number;
  parts: string[];
}

/** the kinds of permanent a board can hide (right-click a player's banner) */
export const BOARD_KINDS = [
  { kind: 'LAND', label: 'Lands', one: 'land' },
  { kind: 'CREATURE', label: 'Creatures', one: 'creature' },
  { kind: 'ARTIFACT', label: 'Artifacts', one: 'artifact' },
  { kind: 'ENCHANTMENT', label: 'Enchantments', one: 'enchantment' },
  { kind: 'PLANESWALKER', label: 'Planeswalkers', one: 'planeswalker' },
  { kind: 'BATTLE', label: 'Battles', one: 'battle' },
  { kind: 'TOKEN', label: 'Tokens', one: 'token' },
] as const;
export type BoardKind = (typeof BOARD_KINDS)[number]['kind'];

const isKind = (permanent: PermanentView, kind: BoardKind) =>
  kind === 'TOKEN' ? permanent.isToken : has(permanent, kind);

/**
 * A board without the permanents of the `hidden` kinds (and what is attached to them), except those `kept` in view
 * (in combat, to choose or chosen: a filter never hides what the game is about), and what it left out.
 */
export function filterBoard(
  battlefield: Record<string, PermanentView>,
  hidden: readonly BoardKind[],
  kept: (id: string) => boolean,
): { shown: Record<string, PermanentView>; hidden: HiddenCards | null } {
  const all = battlefield ?? {};
  if (!hidden.length) return { shown: all, hidden: null };
  const attachedHere = new Set<string>();
  for (const permanent of Object.values(all)) {
    for (const id of permanent.attachments ?? []) if (all[id]) attachedHere.add(id);
  }
  const shown: Record<string, PermanentView> = {};
  const counts = new Map<BoardKind, number>();
  let attached = 0;
  for (const permanent of Object.values(all)) {
    if (attachedHere.has(permanent.id)) continue;
    const attachments = attachmentsOf(permanent, all);
    // counted as the first of its kinds in the menu's order (an artifact creature: a creature)
    const kind = BOARD_KINDS.find((k) => hidden.includes(k.kind) && isKind(permanent, k.kind))?.kind;
    if (kind && ![permanent, ...attachments].some((p) => kept(p.id))) {
      counts.set(kind, (counts.get(kind) ?? 0) + 1);
      attached += attachments.length;
      continue;
    }
    shown[permanent.id] = permanent;
    for (const a of attachments) shown[a.id] = a;
  }
  if (!counts.size) return { shown: all, hidden: null };
  const parts = BOARD_KINDS.filter((k) => counts.has(k.kind)).map((k) => {
    const n = counts.get(k.kind)!;
    return plural(n, k.one);
  });
  if (attached) parts.push(`${attached} attached`);
  const count = [...counts.values()].reduce((a, b) => a + b, 0) + attached;
  return { shown, hidden: { count, parts } };
}

/** the "+N" tile for what a board hides: one untapped card's footprint (layout.ts reads no more of it) */
export function hiddenGroup(hidden: HiddenCards): PermanentGroup {
  const top = { id: 'hidden', tapped: false } as PermanentView;
  return { key: 'hidden', top, members: [top], attachments: [], hidden };
}

const has = (card: CardView, type: string) => (card.cardTypes ?? []).includes(type as never);

/**
 * Summoning sick, as shown: the engine marks every permanent that came this turn, lands too, but it only matters for
 * a creature (so a land just played isn't shown sick, and joins its stack at once)
 */
export const isSick = (permanent: Partial<PermanentView> & CardView) =>
  !!permanent.summoningSickness && has(permanent, 'CREATURE');

/** Attachments render under their host, not as separate permanents. */
function attachmentsOf(permanent: PermanentView, all: Record<string, PermanentView>): PermanentView[] {
  return (permanent.attachments ?? []).map((id) => all[id]).filter((p): p is PermanentView => !!p);
}

/**
 * What makes two permanents the same card on the table (null: shown on its own): same printing, state and text;
 * nothing attached, unmarked, out of combat. Tapped or not is left out — a stack holds both (stackMembers).
 */
function identity(permanent: PermanentView, combatIds: Set<string>, m: Marks, attachments: PermanentView[]) {
  if (attachments.length || combatIds.has(permanent.id) || m.choosable || m.selected) return null;
  // a face-down card is a different card under each back; a mutated one is a pile of cards
  if (permanent.faceDown || permanent.mutated || !permanent.phasedIn) return null;
  return JSON.stringify([
    permanent.name,
    permanent.expansionSetCode,
    permanent.cardNumber,
    permanent.imageNumber,
    permanent.isToken,
    permanent.copy,
    permanent.power,
    permanent.toughness,
    permanent.loyalty,
    permanent.defense,
    permanent.damage ?? 0,
    isSick(permanent),
    permanent.flipped,
    permanent.transformed,
    permanent.controlled,
    permanent.rules ?? [],
    (permanent.counters ?? []).map((c) => [c.name, c.count]),
  ]);
}

export function battlefieldRows(
  battlefield: Record<string, PermanentView>,
  marks: Highlighting['marks'],
  combatIds: Set<string>,
): BattlefieldRows {
  const all = battlefield ?? {};
  const attachedHere = new Set<string>();
  for (const permanent of Object.values(all)) {
    for (const id of permanent.attachments ?? []) if (all[id]) attachedHere.add(id);
  }
  const rows: BattlefieldRows = { creatures: [], lands: [], other: [] };
  // identical permanents, by row and identity: untapped ones you can use (playable), untapped ones you can't,
  // tapped ones, and tapped ones you can still use (an ability without {T})
  type Bucket = {
    usable: PermanentView[];
    idle: PermanentView[];
    tapped: PermanentView[];
    tappedUsable: PermanentView[];
  };
  const buckets = new Map<string, Bucket>();
  // each row keeps its order of first appearance: a stack takes the place of its first card
  const order: Record<keyof BattlefieldRows, (PermanentGroup | string)[]> = {
    creatures: [],
    lands: [],
    other: [],
  };

  const seen = new Map<string, number>();
  for (const permanent of Object.values(all)) {
    if (attachedHere.has(permanent.id)) continue;
    seen.set(permanent.id, seen.size);
    const attachments = attachmentsOf(permanent, all);
    const row = has(permanent, 'CREATURE') ? 'creatures' : has(permanent, 'LAND') ? 'lands' : 'other';
    const m = marks(permanent.id, 'BATTLEFIELD');
    const id = identity(permanent, combatIds, m, attachments);
    if (!id) {
      order[row].push({ key: permanent.id, top: permanent, members: [permanent], attachments });
      continue;
    }
    const base = `${row}|${id}`;
    let bucket = buckets.get(base);
    if (!bucket) {
      bucket = { usable: [], idle: [], tapped: [], tappedUsable: [] };
      buckets.set(base, bucket);
      order[row].push(base);
    }
    const kind = permanent.tapped ? (m.playable ? 'tappedUsable' : 'tapped') : m.playable ? 'usable' : 'idle';
    bucket[kind].push(permanent);
  }

  for (const row of ['creatures', 'lands', 'other'] as const) {
    rows[row] = order[row].flatMap((entry) => {
      if (typeof entry !== 'string') return [entry];
      const { usable, idle, tapped, tappedUsable } = buckets.get(entry)!;
      // every tapped copy lies in the stack of the untapped ones (the usable ones, if any): tapping one turns it in
      // its place. A tapped one you can still use (an ability without {T}) lies nearest, where it can be clicked
      const main = [...(usable.length ? usable : idle), ...tappedUsable, ...tapped];
      const groups: PermanentGroup[] = [];
      for (const members of [main, usable.length ? idle : []]) {
        if (!members.length) continue;
        // keyed by its earliest card, as that card is on its own: the stack stays the same one as its cards tap,
        // untap, come and go, and a card leaving it (damaged, chosen) keeps its place
        const first = members.reduce((a, b) => (seen.get(a.id)! < seen.get(b.id)! ? a : b));
        groups.push({ key: first.id, top: members[0]!, members, attachments: [] });
      }
      return groups;
    });
  }
  // a land's copies together, in the order its name first appears (a land shown on its own beside its stack)
  const first = new Map<string, number>();
  rows.lands.forEach((g, i) => {
    if (!first.has(g.top.name)) first.set(g.top.name, i);
  });
  rows.lands.sort((a, b) => first.get(a.top.name)! - first.get(b.top.name)!);
  return rows;
}

export function combatIdsOf(game: GameView | null): Set<string> {
  const ids = new Set<string>();
  for (const group of game?.combat ?? []) {
    for (const id of Object.keys(group.attackers ?? {})) ids.add(id);
    for (const id of Object.keys(group.blockers ?? {})) ids.add(id);
  }
  return ids;
}

/** The prompt bar's buttons (§5.1) after option overrides (§9 UI.left/right.btn.text). */
export interface PromptButtons {
  left: string | null;
  right: string | null;
  special: string | null;
  undo: boolean;
}

export function promptButtons(
  session: GameSession,
  feedback: Feedback,
  me: PlayerView | null,
): PromptButtons {
  // labels come from the prompt that set this feedback, not from later updates (G5)
  const options = feedback.options ?? {};
  let left: string | null = null;
  let right: string | null = null;
  switch (feedback.mode) {
    case 'QUESTION':
      left = 'Yes';
      right = 'No';
      break;
    case 'CONFIRM':
      left = 'OK';
      right = 'Cancel';
      break;
    case 'CANCEL':
      right = 'Cancel';
      break;
    case 'SELECT':
      right = 'Done';
      break;
    case 'END':
      right = 'Close game';
      break;
    case 'INFORM':
      break;
  }
  const leftOverride = options['UI.left.btn.text'];
  const rightOverride = options['UI.right.btn.text'];
  if (typeof leftOverride === 'string') left = leftOverride.length > 0 ? leftOverride : null;
  if (typeof rightOverride === 'string') right = rightOverride.length > 0 ? rightOverride : null;

  const specialText = options.specialButton;
  const special =
    typeof specialText === 'string' && specialText.length > 0
      ? specialText
      : feedback.special && feedback.mode !== 'END'
        ? 'Special'
        : null;
  // Undo needs the player's undo point; with the stack empty (upstream), or a triggered ability on top: the order
  // and targets just chosen for one's own trigger can be undone (our server's GameImpl.triggerUndoPoint)
  const top = stackTopFirst(session.game ?? null)[0];
  const undo =
    feedback.mode === 'SELECT' &&
    (me?.statesSavedSize ?? 0) > 0 &&
    (!top || top.abilityType === 'TRIGGERED_NONMANA');
  return { left, right, special, undo };
}

/** F2 / Space "confirm" (§5.2): act on the visible affirmative button. */
export function confirmSide(buttons: PromptButtons): 'left' | 'right' | null {
  if (buttons.left === 'OK' || buttons.left === 'Yes') return 'left';
  if (buttons.right === 'OK' || buttons.right === 'Yes' || buttons.right === 'Done') return 'right';
  return null;
}

/** Secondary prompt line built by the client for priority prompts (§2.5 step 5) plus the server's secondMessage. */
export function secondaryText(
  session: GameSession,
  feedback: Feedback,
  myName: string | null,
): string | null {
  const parts: string[] = [];
  const game = session.game;
  if (feedback.mode === 'SELECT' && game) {
    let text = turnText(game, game.activePlayerName === myName) ?? '';
    if (game.step) text += `${text ? ' · ' : ''}${stepLabel(game.step)}`;
    if (game.priorityPlayerName && game.priorityPlayerName !== myName)
      text += ` · ${game.priorityPlayerName} has priority`;
    parts.push(text);
  }
  const second = feedback.options?.secondMessage;
  if (typeof second === 'string' && second.length > 0) parts.push(second);
  return parts.length ? parts.join(' · ') : null;
}

export const STEPS = [
  { step: 'UNTAP', short: 'Untap', abbr: 'U' },
  { step: 'UPKEEP', short: 'Upkeep', abbr: 'Up' },
  { step: 'DRAW', short: 'Draw', abbr: 'D' },
  { step: 'PRECOMBAT_MAIN', short: 'Main 1', abbr: 'M1' },
  { step: 'BEGIN_COMBAT', short: 'Begin combat', abbr: 'BC' },
  { step: 'DECLARE_ATTACKERS', short: 'Attackers', abbr: 'DA' },
  { step: 'DECLARE_BLOCKERS', short: 'Blockers', abbr: 'DB' },
  { step: 'FIRST_COMBAT_DAMAGE', short: 'First strike', abbr: 'FS' },
  { step: 'COMBAT_DAMAGE', short: 'Damage', abbr: 'CD' },
  { step: 'END_COMBAT', short: 'End combat', abbr: 'EC' },
  { step: 'POSTCOMBAT_MAIN', short: 'Main 2', abbr: 'M2' },
  { step: 'END_TURN', short: 'End step', abbr: 'E' },
  { step: 'CLEANUP', short: 'Cleanup', abbr: 'CL' },
] as const;

export function stepLabel(step: string): string {
  return STEPS.find((s) => s.step === step)?.short ?? step;
}

/** Prompt accent follows the old panel colour rule (§5.1): combat red, main phases blue, otherwise green. */
export function promptTone(
  game: GameView | null,
  feedback: Feedback | null,
): 'main' | 'combat' | 'other' | 'idle' {
  if (!feedback || feedback.mode === 'INFORM' || feedback.mode === 'END') return 'idle';
  const phase = game?.phase;
  if (phase === 'COMBAT') return 'combat';
  if (phase === 'PRECOMBAT_MAIN' || phase === 'POSTCOMBAT_MAIN') return 'main';
  return 'other';
}

export function cardsOf(view: CardsView | null | undefined): CardView[] {
  return Object.values(view ?? {});
}

/** Stack shown top first (§2.2 step 6). */
export function stackTopFirst(game: GameView | null): CardView[] {
  return cardsOf(game?.stack).reverse();
}

export type HandCard = { kind: 'full'; card: CardView } | { kind: 'simple'; card: SimpleCardView };

/**
 * The hands shown in the hand strip (§2.2 step 1): your own and the opponents' you control (you play from those); a
 * watcher's, the hands they may see. A player's view of other hands (watchedHands) is in the Zones tab instead.
 */
export function handsOf(
  game: GameView,
  isPlayer: boolean,
): { key: string; label: string; cards: HandCard[] }[] {
  const hands: { key: string; label: string; cards: HandCard[] }[] = [];
  if (isPlayer) {
    hands.push({
      key: 'Your hand',
      label: 'Your hand',
      cards: cardsOf(game.myHand).map((card) => ({ kind: 'full', card })),
    });
    for (const [name, cards] of Object.entries(game.opponentHands ?? {})) {
      hands.push({
        key: name,
        label: `${name}'s hand`,
        cards: Object.values(cards).map((card) => ({ kind: 'simple', card })),
      });
    }
  }
  if (!isPlayer)
    for (const [name, cards] of Object.entries(game.watchedHands ?? {})) {
      hands.push({
        key: name,
        label: `${name}'s hand`,
        cards: Object.values(cards).map((card) => ({ kind: 'simple', card })),
      });
    }
  return hands;
}

/** The priority timer as the old panel drew it: always HH:MM:SS (§6.6). */
export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(sec).padStart(2, '0');
  return `${String(h).padStart(2, '0')}:${mm}:${ss}`;
}

/**
 * A game object by id, from every zone the client sees (GamePanel.LastGameData.allCardsIndex): what card links
 * in the log, chat and prompts and the choice dialog's object hints point at.
 */
export function findCard(game: GameView | null | undefined, id: string): CardView | null {
  if (!game || !id) return null;
  const zones: (Record<string, CardView> | null | undefined)[] = [
    game.myHand,
    game.myHelperEmblems,
    game.stack,
    ...(game.exiles ?? []).map((e) => e.cards),
    ...(game.revealed ?? []).map((r) => r.cards),
    ...(game.lookedAt ?? []).map((l) => l.cards as unknown as Record<string, CardView>),
  ];
  for (const player of game.players ?? []) {
    zones.push(player.battlefield, player.graveyard, player.exile);
    if (player.topCard?.id === id) return player.topCard;
    const command = (player.commandList ?? []).find((o) => o.id === id);
    if (command && (command as { name?: unknown }).name) return command as unknown as CardView;
  }
  for (const zone of zones) {
    const card = zone?.[id];
    // looked-at cards may be bare set/number views; only full cards can be shown
    if (card?.name) return card;
  }
  return null;
}

/** "Your turn" / "Mizzix's turn"; none before the first turn, when the game has no active player yet. */
export function turnText(game: GameView, mine: boolean): string | null {
  if (mine) return 'Your turn';
  return game.activePlayerName ? `${game.activePlayerName}'s turn` : null;
}

/** CardView.showPT: power/toughness is shown for creatures and Vehicles only (the server sends "0" for the rest). */
export function showsPT(card: Pick<CardView, 'cardTypes' | 'subTypes'>): boolean {
  return (
    (card.cardTypes ?? []).includes('CREATURE') || ((card.subTypes ?? []) as string[]).includes('VEHICLE')
  );
}

/** the counters that change P/T (already counted in it, so a permanent's tile doesn't show them) */
export const PT_COUNTERS: readonly string[] = ['+1/+1', '-1/-1'];

/**
 * P/T as the board shows it: damage marked this turn comes off the toughness (3/3 with 1 damage reads 3/2), so the
 * badge, its tooltip and the Inspector agree. `damaged` says whether it did.
 */
export function shownPT(
  card: Pick<CardView, 'power' | 'toughness'>,
  damage = 0,
): { power: string; toughness: string; damaged: boolean } {
  const toughness = card.toughness == null || card.toughness === '' ? NaN : Number(card.toughness);
  const damaged = damage > 0 && Number.isFinite(toughness);
  return {
    power: card.power ?? '',
    toughness: damaged ? String(toughness - damage) : (card.toughness ?? ''),
    damaged,
  };
}

/** a card's own words, for a search: name, types and rules (an ability's text), lower-cased */
export const cardSearchText = (card: CardView): string =>
  [card.name, ...(card.cardTypes ?? []), ...(card.subTypes ?? []), ...(card.rules ?? [])]
    .join(' ')
    .toLowerCase();

/** the server's fixed Done and Cancel rows in an ability or mode choice (Modes.CHOOSE_OPTION_*) */
export const CHOOSE_OPTION_DONE_ID = '33e72ad6-17ae-4bfb-a097-6e7aa06b49e9';
export const CHOOSE_OPTION_CANCEL_ID = '0125bd0c-5610-4eba-bc80-fc6d0a7b9de6';
