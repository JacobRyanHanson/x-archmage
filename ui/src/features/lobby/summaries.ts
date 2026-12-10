/** The New table and New tournament dialogs' words: AI names, a fold's summary in a line, the clock in short. */
import type { PlayerType } from '@/bridge/types';
import {
  BUFFER_TIMES,
  DEFAULT_TABLE,
  MULLIGANS,
  SKILL_LEVELS,
  TIME_LIMITS,
  type CustomOptions,
  type TableSettings,
} from './tableSettings';

export type MatchValues = Pick<TableSettings, 'winsNeeded' | 'timeLimit' | 'bufferTime'>;

const AI_NAMES: Partial<Record<PlayerType, string>> = {
  COMPUTER_MAD: 'Mad AI',
  COMPUTER_MONTE_CARLO: 'Monte Carlo AI',
  COMPUTER_DRAFT_BOT: 'Draft bot',
};
export const aiName = (type: PlayerType) => AI_NAMES[type] ?? type;

export const SKILLS = Array.from({ length: 10 }, (_, i) => ({ value: i + 1, label: String(i + 1) }));

export const labelOf = <T extends string>(list: [T, string][], value: T) =>
  list.find(([v]) => v === value)?.[1] ?? value;

/** "40 min each, 10 s buffer" */
export function clockText(s: MatchValues): string {
  const clock =
    s.timeLimit === 'NONE'
      ? 'No clock'
      : `${labelOf(TIME_LIMITS, s.timeLimit).replace(' minutes', ' min')} each`;
  return s.bufferTime === 'NONE'
    ? clock
    : `${clock}, ${labelOf(BUFFER_TIMES, s.bufferTime).replace(/ seconds?/, ' s')} buffer`;
}

export type JoinFields = Pick<
  TableSettings,
  'spectators' | 'rollback' | 'rated' | 'quitRatio' | 'minimumRating' | 'skill'
> &
  Partial<Pick<TableSettings, 'edhPowerLevel'>>;

/** "Who may join", folded: its values in a line, those changed from the default marked */
export function joinSummary(s: JoinFields): { text: string; changed?: boolean }[] {
  const d = DEFAULT_TABLE;
  return [
    { text: `${labelOf(SKILL_LEVELS, s.skill)} players`, changed: s.skill !== d.skill },
    { text: `Spectators ${s.spectators ? 'on' : 'off'}`, changed: s.spectators !== d.spectators },
    { text: `Rollbacks ${s.rollback ? 'on' : 'off'}`, changed: s.rollback !== d.rollback },
    { text: s.rated ? 'Rated' : 'Unrated', changed: s.rated !== d.rated },
    {
      text: s.quitRatio >= 100 ? 'Any quit ratio' : `Quit ratio ${s.quitRatio}% or less`,
      changed: s.quitRatio !== d.quitRatio,
    },
    ...(s.minimumRating ? [{ text: `Rating ${s.minimumRating} or more`, changed: true }] : []),
    ...(s.edhPowerLevel ? [{ text: `Power level ${s.edhPowerLevel} or less`, changed: true }] : []),
  ];
}

/** "House rules", folded: its values in a line, those changed from the game's own marked */
export function houseSummary(
  s: CustomOptions,
  start: { life: number; hand: number },
): { text: string; changed?: boolean }[] {
  return [
    {
      text:
        s.mulliganType === 'GAME_DEFAULT'
          ? 'Default mulligan'
          : `${labelOf(MULLIGANS, s.mulliganType)} mulligan`,
      changed: s.mulliganType !== 'GAME_DEFAULT',
    },
    {
      text: s.freeMulligans
        ? `${s.freeMulligans} free mulligan${s.freeMulligans > 1 ? 's' : ''}`
        : 'No free mulligans',
      changed: s.freeMulligans !== 0,
    },
    { text: `Life ${s.customLife ? s.life : start.life}`, changed: s.customLife },
    { text: `Hand size ${s.customHandSize ? s.handSize : start.hand}`, changed: s.customHandSize },
    ...(s.planechase ? [{ text: 'Planechase', changed: true }] : []),
    ...(s.emblems ? [{ text: 'Emblem cards', changed: true }] : []),
  ];
}

/** the parts of a fold's summary changed from their defaults, or null for none */
export function changedText(parts: { text: string; changed?: boolean }[]): string | null {
  const changed = parts.filter((p) => p.changed).map((p) => p.text);
  return changed.length ? changed.join(', ') : null;
}
