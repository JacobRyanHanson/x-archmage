/** What goes in a game's notifications (the side panel's bell), for the panel and for whatever else tells of them. */
import type { LogEntry } from '@/state/games';
import { rollbackNote } from '@/state/serverText';

/** a message the server sent you alone, or a server message: read in the log, among the game's lines */
export const isNote = (e: LogEntry) => e.type === 'PERSONAL' || e.type === 'SERVER';

/** a note, or a game line about a rollback (rollbackNote), still in the notifications (until dismissed) */
export const isAlert = (e: LogEntry) =>
  (isNote(e) || (e.type === 'GAME' && !!rollbackNote(e.message))) && !e.closed;

/** an alert as the notifications word it: a rollback line in plain words, any other as it came */
export const alertEntry = (e: LogEntry): LogEntry =>
  e.type === 'GAME' ? { ...e, message: rollbackNote(e.message) ?? e.message } : e;
