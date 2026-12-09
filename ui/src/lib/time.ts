/** Time as the app shows it: clock times, durations and countdowns. */

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * "21:14" (24-hour, local; "21:14:05" with seconds) from a server time: a date string, or "HH:mm" already. Nothing for
 * nothing; a time that can't be read comes back as it was.
 */
export function clockTime(time: string | null | undefined, seconds = false): string | null {
  if (!time) return null;
  if (!seconds && /^\d{1,2}:\d{2}$/.test(time)) return time;
  const date = new Date(time);
  return Number.isNaN(date.getTime())
    ? time
    : date.toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        ...(seconds ? { second: '2-digit' } : {}),
        hour12: false,
      });
}

/** "45 min", "2 h 5 min": a length of time, to the nearest minute */
export function duration(ms: number): string {
  const minutes = Math.round(ms / 60000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** a date and time in the user's locale; a value that can't be read comes back as it was */
export function dateTime(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

/** "MM:SS" of a number of seconds, as the countdowns show it */
export const minutesSeconds = (seconds: number) => `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}`;

/** a server countdown: `timeout` seconds as of `timeoutAt` (0 = none) */
export interface Countdown {
  timeout: number;
  timeoutAt: number;
}

/** the countdown's whole seconds left now */
export function timeLeft(c: Countdown, now = Date.now()): number {
  if (!c.timeout) return 0;
  return Math.max(0, c.timeout - Math.floor((now - c.timeoutAt) / 1000));
}
