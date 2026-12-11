/**
 * The evergreen keywords a permanent has right now, for the icons down its left edge. Read from the rules the server
 * sends for the permanent as it is (PermanentView.rules: its current abilities, gained ones included and lost ones
 * gone), never from the printed card, so the icons follow the game.
 *
 * Only keyword lines count: "Flying, vigilance" or "Protection from red" give icons; "Equipped creature has flying"
 * (on the Equipment) or "As long as …, it has flying" (a condition) don't, as the permanent doesn't have them by that.
 */

import { MANA_COLORS, type ColorLetter } from '@/components/mtg/manaColors';

export type KeywordKey =
  | 'flying'
  | 'first strike'
  | 'double strike'
  | 'deathtouch'
  | 'lifelink'
  | 'vigilance'
  | 'trample'
  | 'reach'
  | 'menace'
  | 'defender'
  | 'hexproof'
  | 'indestructible'
  | 'protection'
  | 'ward';

export interface Keyword {
  key: KeywordKey;
  /** as the card says it: "Protection from red", "Ward {2}" */
  text: string;
  /** what follows "from" or "ward": "red", "{2}", "Pay 3 life" */
  detail?: string;
}

/** in the order the icons stand, top down: evasion, then combat, then what keeps it alive (hexproof, protection
 * and ward in that order in the card's corner, CORNER) */
const PATTERNS: [KeywordKey, RegExp][] = [
  ['flying', /^flying$/],
  ['menace', /^menace$/],
  ['trample', /^trample(?: over planeswalkers)?$/],
  ['reach', /^reach$/],
  ['first strike', /^first strike$/],
  ['double strike', /^double strike$/],
  ['deathtouch', /^deathtouch$/],
  ['lifelink', /^lifelink$/],
  ['vigilance', /^vigilance$/],
  ['defender', /^defender$/],
  ['hexproof', /^hexproof(?: from (.+))?$/],
  ['protection', /^protection from (.+)$/],
  ['ward', /^ward\s*(?:[—–-]\s*)?(.+)$/],
  ['indestructible', /^indestructible$/],
];

const RANK = new Map(PATTERNS.map(([key], i) => [key, i]));

/** a rule's words without markup or reminder text: "Trample <i>(This creature …)</i>" → "Trample" */
const plain = (rule: string) =>
  rule
    .replace(/<[^>]*>/g, '')
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.$/, '');

/** a permanent's keywords, all of them and split into its corner chips and its tags (each in keywordsOf's order) */
export interface PlacedKeywords {
  all: readonly Keyword[];
  corner: readonly Keyword[];
  tags: readonly Keyword[];
}

/** what keeps it from being targeted: shown in the card's top left corner, under a token's mark, not as tags */
const CORNER: ReadonlySet<KeywordKey> = new Set(['hexproof', 'protection', 'ward']);

const NONE: PlacedKeywords = { all: [], corner: [], tags: [] };

/**
 * Tiles re-render on every game update with new rules arrays: the same words are read and split once, and the same
 * arrays come back (so what is built from them can be kept too).
 */
const cache = new Map<string, PlacedKeywords>();
const CACHE_MAX = 500;

export function placedKeywords(rules: readonly string[] | null | undefined): PlacedKeywords {
  if (!rules?.length) return NONE;
  const id = rules.join('\n');
  let placed = cache.get(id);
  if (!placed) {
    if (cache.size >= CACHE_MAX) cache.clear();
    const all = readKeywords(rules);
    placed = {
      all,
      corner: all.filter((k) => CORNER.has(k.key)),
      tags: all.filter((k) => !CORNER.has(k.key)),
    };
    cache.set(id, placed);
  }
  return placed;
}

export function keywordsOf(rules: readonly string[] | null | undefined): readonly Keyword[] {
  return placedKeywords(rules).all;
}

function readKeywords(rules: readonly string[]): Keyword[] {
  const found: Keyword[] = [];
  const seen = new Set<string>();
  for (const rule of rules) {
    // "Flying, first strike" is one line; "protection from white, from blue" (or "and from blue") goes on with "from"
    const parts: string[] = [];
    for (const part of plain(rule).split(/\s*[,;]\s*|\s+(?=and from )/i))
      if (/^(and )?from /i.test(part) && parts.length)
        parts.push(parts.at(-1)!.replace(/ from .*/i, ` ${part.replace(/^and /i, '')}`));
      else parts.push(part);
    for (const part of parts) {
      const lower = part.toLowerCase();
      for (const [key, pattern] of PATTERNS) {
        const match = pattern.exec(lower);
        if (!match) continue;
        const text = part.charAt(0).toUpperCase() + part.slice(1);
        // one icon per keyword, but each hexproof, protection and ward is its own (CornerChips merges them)
        const id = key === 'protection' || key === 'ward' || key === 'hexproof' ? lower : key;
        if (!seen.has(id)) {
          seen.add(id);
          const detail = match[1] ? part.slice(part.length - match[1].length).trim() : undefined;
          found.push({ key, text, ...(detail ? { detail } : {}) });
        }
        break;
      }
    }
  }
  // double strike says first strike already
  const shown = found.some((k) => k.key === 'double strike')
    ? found.filter((k) => k.key !== 'first strike')
    : found;
  return shown.sort((a, b) => RANK.get(a.key)! - RANK.get(b.key)!);
}

/** the colour a protection or hexproof is from, when it is one: "red" → R */
export function colorOf(detail: string | undefined): ColorLetter | null {
  const key = detail?.toLowerCase();
  return MANA_COLORS.find((c) => c.key === key)?.letter ?? null;
}
