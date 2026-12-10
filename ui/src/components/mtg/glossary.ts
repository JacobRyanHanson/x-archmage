/**
 * Plain-language explanations for rules terms and mana symbols, shown as tooltips in card text (the pinned card
 * preview) and on table state badges. Display-only: nothing here affects how the game is played.
 */

export const KEYWORDS: Record<string, string> = {
  // evergreen keyword abilities
  flying: 'Can only be blocked by creatures with flying or reach.',
  reach: 'Can block creatures with flying.',
  trample:
    'Excess combat damage beyond what is lethal to its blockers is dealt to the player or planeswalker it attacks.',
  haste: 'Can attack and use {T} abilities the turn it comes under your control.',
  vigilance: 'Attacking does not cause it to tap.',
  lifelink: 'Damage dealt by this also causes its controller to gain that much life.',
  deathtouch: 'Any amount of damage it deals to a creature is enough to destroy it.',
  'first strike': 'Deals combat damage before creatures without first strike.',
  'double strike': 'Deals both first-strike and regular combat damage.',
  menace: 'Can only be blocked by two or more creatures.',
  hexproof: "Can't be the target of spells or abilities your opponents control.",
  shroud: "Can't be the target of any spells or abilities.",
  indestructible: 'Isn\'t destroyed by lethal damage or effects that say "destroy".',
  defender: "Can't attack.",
  flash: 'Can be cast any time you could cast an instant.',
  ward: 'Whenever it becomes the target of a spell or ability an opponent controls, counter it unless that player pays the ward cost.',
  protection:
    "Can't be blocked, targeted, dealt damage, enchanted or equipped by anything with the stated quality.",
  prowess: 'Whenever you cast a noncreature spell, this creature gets +1/+1 until end of turn.',
  equip: 'Attach to target creature you control. Equip only as a sorcery.',
  enchant: 'What this Aura can be attached to.',
  // common mechanics
  flashback: 'You may cast this card from your graveyard for its flashback cost, then exile it.',
  kicker: 'You may pay an additional cost as you cast this spell for an extra effect.',
  cycling: 'Pay the cycling cost and discard this card to draw a card.',
  scry: 'Look at that many cards from the top of your library, then put any of them on the bottom and the rest back in any order.',
  surveil:
    'Look at that many cards from the top of your library, then put any of them into your graveyard and the rest back in any order.',
  mill: "Put that many cards from the top of a library into its owner's graveyard.",
  landfall: 'Triggers whenever a land enters under your control.',
  convoke: 'Your creatures can help cast this spell. Each one you tap pays for {1} or one mana of its color.',
  cascade:
    'When you cast this, exile cards from the top of your library until you hit a cheaper nonland card. You may cast it free.',
  affinity: 'This spell costs {1} less to cast for each of the stated permanents you control.',
  storm: 'When you cast this, copy it for each spell cast before it this turn.',
  toxic: 'Players dealt combat damage by this also get that many poison counters.',
  infect: 'Deals damage to creatures as -1/-1 counters and to players as poison counters.',
  wither: 'Deals damage to creatures in the form of -1/-1 counters.',
  persist: 'When it dies, if it had no -1/-1 counters, return it with a -1/-1 counter.',
  undying: 'When it dies, if it had no +1/+1 counters, return it with a +1/+1 counter.',
  proliferate:
    'Choose any number of permanents and/or players, then give each another counter of each kind already there.',
  explore:
    'Reveal the top card of your library. A land goes to your hand; otherwise put a +1/+1 counter on this and you may mill that card.',
  fight: 'Each creature deals damage equal to its power to the other.',
  transform: 'Turn this double-faced card over to its other face.',
  // game terms
  exile: 'Moved to the exile zone, out of the game unless something returns it.',
  sacrifice: "Move a permanent you control to its owner's graveyard. Sacrificing is not destroying.",
  destroy: "Move a permanent to its owner's graveyard. Indestructible permanents ignore this.",
  'mana value': "The total amount of mana in a card's mana cost, ignoring color.",
  'any target': 'Any creature, player, planeswalker or battle.',
  token: 'A permanent that is not a card. It ceases to exist when it leaves the battlefield.',
  treasure: 'A Treasure token: "{T}, Sacrifice this: Add one mana of any color."',
  food: 'A Food token: "{2}, {T}, Sacrifice this: You gain 3 life."',
  clue: 'A Clue token: "{2}, Sacrifice this: Draw a card."',
  poison: 'A player with ten or more poison counters loses the game.',
  'summoning sick':
    "Came under your control this turn, so it can't attack or use {T} abilities yet (unless it has haste).",
  tapped: "Turned sideways. Tapped permanents can't attack, block or pay {T} costs until they untap.",
  loyalty:
    'Activating a loyalty ability adds or removes loyalty counters. A planeswalker with no loyalty dies.',
};

const MANA: Record<string, string> = {
  T: 'Tap this permanent',
  Q: 'Untap this permanent',
  W: 'One white mana',
  U: 'One blue mana',
  B: 'One black mana',
  R: 'One red mana',
  G: 'One green mana',
  C: 'One colorless mana',
  S: 'One mana from a snow source',
  X: 'X: an amount you choose',
  E: 'One energy counter',
};

/** Tooltip text for a mana/tap symbol body, e.g. `T`, `G`, `2`, `W/U`, `G/P`. */
export function symbolHelp(symbol: string): string | null {
  const s = symbol.toUpperCase();
  if (MANA[s]) return MANA[s];
  if (/^\d+$/.test(s)) return `${s} generic mana (any type)`;
  const parts = s.split('/');
  if (parts.length === 2) {
    const [a = '', b = ''] = parts;
    if (b === 'P') return `${MANA[a] ?? a} or 2 life (Phyrexian)`;
    const left = /^\d+$/.test(a) ? `${a} generic mana` : MANA[a]?.toLowerCase();
    const right = MANA[b]?.toLowerCase();
    if (left && right) return `Either ${left} or ${right}`;
  }
  return null;
}

const KEYWORD_RE = new RegExp(
  `\\b(${Object.keys(KEYWORDS)
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')})(s|es|d|ed)?\\b`,
  'gi',
);

/** Splits plain text into strings and `{ word, help }` keyword hits. */
export function splitKeywords(text: string): (string | { word: string; help: string })[] {
  const out: (string | { word: string; help: string })[] = [];
  let last = 0;
  for (const match of text.matchAll(KEYWORD_RE)) {
    const index = match.index ?? 0;
    const help = KEYWORDS[(match[1] ?? '').toLowerCase()];
    if (!help) continue;
    if (index > last) out.push(text.slice(last, index));
    out.push({ word: match[0], help });
    last = index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** Counters on permanents and players. */
export const COUNTERS: Record<string, string> = {
  '+1/+1': 'Each gives +1 power and +1 toughness.',
  '-1/-1': 'Each gives -1 power and -1 toughness. A +1/+1 and a -1/-1 counter cancel out.',
  loyalty: KEYWORDS.loyalty ?? '',
  defense: 'A battle is defeated when its last defense counter is removed.',
  poison: KEYWORDS.poison ?? '',
  energy: 'A resource some cards pay with ({E}). Kept until spent.',
  experience: 'Some commanders get stronger with each experience counter you have.',
  rad: 'At the start of your first main phase, mill that many cards; lose 1 life and a rad counter per nonland milled.',
  ticket: 'Collected and spent by certain Un-cards and attractions.',
  charge: 'A generic counter that the card itself says how to use.',
  time: 'Usually from suspend or vanishing: one is removed each upkeep.',
  lore: 'Sagas get a lore counter each precombat main phase and trigger the matching chapter.',
  shield: 'If it would be dealt damage or destroyed, remove a shield counter instead.',
  stun: 'If it would untap, remove a stun counter instead.',
  oil: 'Spent by Phyrexian cards for their effects.',
};

/** What happens in each step of the turn (shown on the phase bar). */
export const STEP_HELP: Record<string, string> = {
  UNTAP: "The active player's permanents untap. No one gets priority.",
  UPKEEP: '"At the beginning of your upkeep" abilities trigger.',
  DRAW: 'The active player draws a card.',
  PRECOMBAT_MAIN: 'Play a land and cast spells of any type.',
  BEGIN_COMBAT: 'Last chance to act before attackers are declared.',
  DECLARE_ATTACKERS: 'The active player chooses which creatures attack and whom.',
  DECLARE_BLOCKERS: 'The defending players choose blockers.',
  FIRST_COMBAT_DAMAGE: 'Creatures with first strike or double strike deal their damage.',
  COMBAT_DAMAGE: 'Remaining creatures deal combat damage.',
  END_COMBAT: '"At end of combat" abilities trigger.',
  POSTCOMBAT_MAIN: 'Play a land (if you have not) and cast spells of any type.',
  END_TURN: '"At the beginning of the end step" abilities trigger.',
  CLEANUP: 'Discard to hand size; damage wears off and "until end of turn" effects end.',
};

export const ZONES: Record<string, string> = {
  Library: 'Cards left to draw, face down.',
  Hand: 'Cards held, hidden from opponents.',
  Graveyard: 'Destroyed, discarded and resolved cards. Click to look through it.',
  Exile: 'Cards removed from the game. Click to look through it.',
  'Command zone': 'Commanders, emblems and similar objects. Click to view.',
  Sideboard: 'Cards outside the game you may be able to get. Click to view.',
};

export const DESIGNATIONS: Record<string, string> = {
  Monarch: 'Draws an extra card at the beginning of their end step. Deal combat damage to them to take it.',
  Initiative:
    'Ventures into the Undercity when gained and at their upkeep. Deal combat damage to them to take it.',
  "City's Blessing":
    'From ascend: with ten or more permanents they got it, and they keep it for the rest of the game.',
  Speed:
    'Goes up by 1 (to at most 4) the first time each turn an opponent loses life during their turn. Some abilities work only at max speed.',
  'Enduring Story':
    'From storied: with three or more artifacts, legendaries and/or Sagas they got it, and they keep it for the rest of the game.',
};
