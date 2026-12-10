/**
 * The automatic game log (GameEndDialog.saveGameLog, pref gameLogAutoSave): when a game ends, its log is written
 * to gamelogs/<start yyyyMMdd_HHmmss>_<game type>_<game number in the match>.html, as the old log pane's HTML
 * on a black page with a line break before each entry.
 */
import { bridgeApi } from '@/bridge/client';
import type { GameEndView } from '@/bridge/types';
import type { LogEntry } from './games';

/** Dates arrive as ISO-8601 instants in UTC (or epoch milliseconds), typed as strings by the generator. */
export function toMillis(value: unknown): number | null {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value) {
    const n = /^\d+$/.test(value) ? Number(value) : Date.parse(value);
    return Number.isNaN(n) ? null : n;
  }
  return null;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** SimpleDateFormat("yyyyMMdd_HHmmss"), local time */
export function stamp(millis: number): string {
  const d = new Date(millis);
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_` +
    `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  );
}

export function gameLogFileName(view: GameEndView): string {
  const type = (view.matchView?.gameType ?? '').replace(/[/\\]/g, '-');
  const number = view.matchView?.games?.length ?? 0;
  return `${stamp(toMillis(view.startTime) ?? Date.now())}_${type}_${number}.html`;
}

/** ChatPanelBasic's colours (§8.3) */
const TIMESTAMP_COLOR = '#CCCC33';
function colors(entry: LogEntry, me: string | null): { name: string; text: string; separator: string } {
  if (entry.type === 'STATUS') return { name: '#FFCC33', text: '#FFCC33', separator: ' ' };
  if (entry.type === 'USER_INFO') return { name: 'Yellow', text: 'Yellow', separator: ' ' };
  const text = entry.color === 'ORANGE' ? 'Orange' : entry.color === 'YELLOW' ? 'Yellow' : 'White';
  return { name: entry.username === me ? '#7FFFD4' : '#FF7F50', text, separator: ': ' };
}

function clock(time: string | null): string | null {
  const millis = toMillis(time);
  if (millis == null) return time || null;
  const d = new Date(millis);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function gameLogHtml(log: LogEntry[], me: string | null): string {
  // the saved log is the old client's chat panel: our own lines (a message for you, a server message) were never in it
  const lines = log
    .filter((entry) => entry.type !== 'PERSONAL' && entry.type !== 'SERVER')
    .map((entry) => {
      const c = colors(entry, me);
      const time = clock(entry.time);
      const prefix = time
        ? `<br><font color="${TIMESTAMP_COLOR}">${time}${entry.turnInfo ? `, ${entry.turnInfo}` : ''}: </font>`
        : '<br>';
      const name = entry.username ? `<font color="${c.name}">${entry.username}${c.separator}</font>` : '';
      return `${prefix}${name}<font color="${c.text}">${entry.message}</font>`;
    });
  return `<html>\n<head>\n</head>\n<body style="background-color:black">\n${lines.join('\n')}\n</body>\n</html>\n`;
}

export async function saveGameLog(view: GameEndView, log: LogEntry[], me: string | null): Promise<void> {
  if (!view.matchView?.games?.length) return;
  await bridgeApi('appendGameLog', gameLogFileName(view), gameLogHtml(log, me), true);
}
