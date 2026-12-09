/**
 * The draft log file (DraftPickLogger, docs/spec/client-behavior.md §6.8), byte for byte: a header with the players,
 * then every pick with the booster it came from. The client never hears which card the server picked for it on a
 * timeout, so each pick is logged when the next booster arrives, from the last card of the picks.
 */
import { stamp } from '@/state/gameLog';

const pad = (n: number) => String(n).padStart(2, '0');

/** Draft_<yyyyMMdd_HHmmss>_<draftId>.draft */
export function draftLogName(draftId: string, now = new Date()): string {
  return `Draft_${stamp(now.getTime())}_${draftId}.draft`;
}

/** SimpleDateFormat "M/d/yyyy h:mm:ss a" */
function logTime(d: Date): string {
  const h = d.getHours() % 12 || 12;
  return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()} ${h}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${
    d.getHours() < 12 ? 'AM' : 'PM'
  }`;
}

export function draftLogHeader(draftId: string, players: string[], now = new Date()): string {
  return `Event #: ${draftId}\nTime:    ${logTime(now)}\nPlayers:\n${players.map((p) => `    ${p}\n`).join('')}\n`;
}

export function draftLogPick(
  setCode: string,
  packNo: number,
  pickNo: number,
  pick: string,
  booster: string[],
): string {
  const head = pickNo === 1 ? `------ ${setCode} ------\n\n` : '';
  const lines = booster.map((name) => `${pick === name ? '--> ' : '    '}${name}\n`).join('');
  return `${head}Pack ${packNo} pick ${pickNo}:\n${lines}\n`;
}

/** getCurrentSetCode: the pack's set, or three spaces */
export const logSetCode = (setCodes: string[] | undefined, packNo: number) =>
  (setCodes && setCodes.length >= packNo && setCodes[packNo - 1]) || '   ';

/**
 * logLastPick: what to write when a booster arrives, and the booster to remember for the next one. `previous` is the
 * last booster's card names (null before the first); `lastPick` the name of the last card in the picks.
 */
export function logOnBooster(
  previous: string[] | null,
  lastPick: string | null,
  booster: string[],
  setCode: string,
  packNo: number,
  pickNo: number,
): string {
  let text = '';
  if (previous && lastPick != null && previous.length > 1) {
    text += draftLogPick(setCode, packNo, pickNo - 1, lastPick, previous);
  }
  if (booster.length === 1) text += draftLogPick(setCode, packNo, pickNo, booster[0]!, booster);
  return text;
}
