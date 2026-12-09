/**
 * The lobby's table filters, exactly as TablesPanel.setTableFilter applied them (docs/spec/client-behavior.md §2.5):
 * toggles in groups; inside a group the selected toggles are OR-ed (regexes against one column), the groups are
 * AND-ed, and a group with nothing selected shows nothing. The regexes are kept verbatim. They test the table's deck
 * type, which is the deck validator's own name ("Commander", "Constructed - Amonkhet Block"), not the server
 * config's "Variant Magic - …" label.
 */
import type { TableView } from '@/bridge/types';

/** every toggle, in the order of the old client's persisted `tablePanelFilterSettings` string */
export const FILTER_KEYS = [
  'Waiting',
  'Active',
  'Finished',
  'Match',
  'TourneyConstructed',
  'TourneyLimited',
  'Block',
  'Standard',
  'Modern',
  'Legacy',
  'Vintage',
  'Premodern',
  'Commander',
  'TinyLeader',
  'Limited',
  'Other',
  'Beginner',
  'Casual',
  'Serious',
  'Rated',
  'Unrated',
  'Open',
  'Password',
  'Oathbreaker',
  'Pioneer',
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];

/** `x` = selected, `-` = not; a missing position counts as selected (TableUtil) */
export function parseFilters(saved: string): Set<FilterKey> {
  return new Set(FILTER_KEYS.filter((_, i) => saved[i] !== '-'));
}
export function serializeFilters(selected: Set<FilterKey>): string {
  return FILTER_KEYS.map((key) => (selected.has(key) ? 'x' : '-')).join('');
}

/** the table's value for a column, as the old table model rendered it */
type Column = (table: TableView) => string;
const status: Column = (t) => t.tableStateText;
const gameType: Column = (t) => t.gameType;
const deckType: Column = (t) => t.deckType;
const skill: Column = (t) => SKILL_STARS[t.skillLevel] ?? '';
const rated: Column = (t) => (t.rated ? 'YES' : '');
const password: Column = (t) => (t.passworded ? 'YES' : '');

export const SKILL_STARS: Record<string, string> = { BEGINNER: '*', CASUAL: '**', SERIOUS: '***' };

export interface FilterGroup {
  label: string;
  column: Column;
  toggles: { key: FilterKey; label: string; pattern: RegExp }[];
}

const commander =
  /^Commander|^Duel Commander|^Centurion Commander|^Penny Dreadful Commander|^Freeform Commander|^Freeform Unlimited Commander|^MTGO 1v1 Commander|^Duel Brawl|^Brawl/;
const other =
  /^Momir Basic|^Constructed - Pauper|^Constructed - Frontier|^Constructed - Extended|^Constructed - Eternal|^Constructed - Historical|^Constructed - Super|^Constructed - Freeform|^Constructed - Freeform Unlimited|^Australian Highlander|^European Highlander|^Canadian Highlander|^Constructed - Old|^Constructed - Historic/;

/** "Finished" is not a row filter: it shows the finished-matches list (and polls it) */
export const FILTER_GROUPS: FilterGroup[] = [
  {
    label: 'State',
    column: status,
    toggles: [
      { key: 'Waiting', label: 'Waiting', pattern: /Waiting/ },
      { key: 'Active', label: 'Active', pattern: /Dueling|Constructing|Drafting|Sideboard/ },
    ],
  },
  {
    label: 'Type',
    column: gameType,
    toggles: [
      { key: 'Match', label: 'Match', pattern: /Two|Commander|Free|Tiny|Momir/ },
      { key: 'TourneyConstructed', label: 'Constructed tourney', pattern: /Constructed/ },
      { key: 'TourneyLimited', label: 'Limited tourney', pattern: /Booster|Sealed|Jumpstart/ },
    ],
  },
  {
    label: 'Format',
    column: deckType,
    toggles: [
      { key: 'Standard', label: 'Standard', pattern: /^Constructed - Standard/ },
      { key: 'Pioneer', label: 'Pioneer', pattern: /^Constructed - Pioneer/ },
      { key: 'Modern', label: 'Modern', pattern: /^Constructed - Modern/ },
      { key: 'Legacy', label: 'Legacy', pattern: /^Constructed - Legacy/ },
      { key: 'Vintage', label: 'Vintage', pattern: /^Constructed - Vintage/ },
      { key: 'Premodern', label: 'Premodern', pattern: /^Constructed - Premodern/ },
      { key: 'Block', label: 'Block', pattern: /^Constructed.*Block/ },
      { key: 'Commander', label: 'Commander', pattern: commander },
      { key: 'TinyLeader', label: 'Tiny Leaders', pattern: /^Tiny/ },
      { key: 'Oathbreaker', label: 'Oathbreaker', pattern: /^Oathbreaker/ },
      { key: 'Limited', label: 'Limited', pattern: /^Limited/ },
      { key: 'Other', label: 'Other', pattern: other },
    ],
  },
  {
    label: 'Skill',
    column: skill,
    toggles: [
      { key: 'Beginner', label: 'Beginner', pattern: /^\*$/ },
      { key: 'Casual', label: 'Casual', pattern: /^\*\*$/ },
      { key: 'Serious', label: 'Serious', pattern: /^\*\*\*$/ },
    ],
  },
  {
    label: 'Rated',
    column: rated,
    toggles: [
      { key: 'Rated', label: 'Rated', pattern: /^YES/ },
      { key: 'Unrated', label: 'Unrated', pattern: /^((?!YES).)*$/ },
    ],
  },
  {
    label: 'Password',
    column: password,
    toggles: [
      { key: 'Open', label: 'Open', pattern: /^((?!YES).)*$/ },
      { key: 'Password', label: 'Password', pattern: /^YES/ },
    ],
  },
];

/** the tables to list: every group matches, and the owner/players string is not on the ignore list */
export function filterTables(tables: TableView[], selected: Set<FilterKey>, ignored: string[]): TableView[] {
  // a group with nothing selected shows nothing
  if (FILTER_GROUPS.some((g) => !g.toggles.some((t) => selected.has(t.key)))) return [];
  return tables.filter(
    (table) =>
      !ignored.includes(table.controllerName) &&
      FILTER_GROUPS.every((group) => {
        const value = group.column(table);
        return group.toggles.some((t) => selected.has(t.key) && t.pattern.test(value));
      }),
  );
}

/** "occupied/total" → free seats first, then newest first (the old default sort) */
export function sortTables(tables: TableView[]): TableView[] {
  const free = (t: TableView) => {
    const [taken, total] = t.seatsInfo.split('/').map(Number);
    return (total ?? 0) - (taken ?? 0);
  };
  return [...tables].sort(
    (a, b) =>
      Number(free(a) === 0) - Number(free(b) === 0) ||
      new Date(b.createTime).getTime() - new Date(a.createTime).getTime(),
  );
}
