/**
 * Sending a chat line, for every chat (lobby, table, tournament, game), as ChatPanelBasic + SessionHandler did
 * (docs/spec/client-behavior.md §8.2, §8.4): too long → a warning and the text stays; the ignore commands are
 * answered locally; everything else (including the server's \commands) goes to the server unchanged.
 */
import { session } from '@/bridge/client';
import type { ChatMessage } from '@/bridge/types';
import { useApp } from './app';
import { onChat } from './events';
import { currentHost, usePrefs } from './prefs';

/** Constants.MAX_CHAT_MESSAGE_SIZE */
const MAX_CHAT_MESSAGE_SIZE = 500;
/** IgnoreList.MAX_IGNORE_LIST_SIZE */
const MAX_IGNORE = 500;

/** Sends `text` to `chatId`. False when it was refused (too long), so the input keeps it. */
export function sendChatMessage(chatId: string, text: string): boolean {
  if (text.length > MAX_CHAT_MESSAGE_SIZE) {
    useApp.getState().showMessage('Chat', "Can't send too long message");
    return false;
  }
  const reply = localCommand(text);
  if (reply !== null) {
    // injected like a CHATMESSAGE on the same chat: no name, now, blue (a plain TALK line, no sound)
    onChat(chatId, {
      username: '',
      message: `<font color=yellow>${reply}</font>`,
      time: new Date().toISOString(),
      turnInfo: '',
      color: 'BLUE',
      soundToPlay: null as never,
      messageType: 'TALK',
    } as ChatMessage);
    return true;
  }
  void session('sendChatMessage', chatId, text).catch(() => undefined);
  return true;
}

/** the ignore list's usage text (IgnoreList.usage) */
export function ignoreUsage(host: string): string {
  return (
    `\\ignore - shows your ignore list on ${host}` +
    `<br/>\\ignore [username] - add a username to your ignore list on ${host}` +
    `<br/>\\unignore [username] - remove a username from your ignore list on ${host}`
  );
}

/** LocalCommands.handleLocalCommands: the answer for \ignore / \unignore (either slash), or null */
function localCommand(text: string): string | null {
  const tokens = text.split(' ');
  const command = tokens[0] ?? '';
  if (!/^[\\/](un)?ignore$/.test(command)) return null;
  const target = tokens.slice(1).join(' ');
  const prefs = usePrefs.getState();
  const host = currentHost(prefs);
  const list = prefs.ignoreList[host] ?? [];
  const save = (next: string[]) => prefs.set('ignoreList', { ...prefs.ignoreList, [host]: next });
  if (command.endsWith('unignore')) {
    if (!target) return ignoreUsage(host);
    if (!list.includes(target))
      return `No such user "${target}" on your ignore list on ${host} (total: ${list.length})`;
    const next = list.filter((name) => name !== target);
    save(next);
    return `Removed ${target} from your ignore list on ${host} (total: ${next.length})`;
  }
  if (!target)
    return `Current ignore list on ${host} (total: ${list.length}): [${[...list].sort().join(', ')}]`;
  if (list.length >= MAX_IGNORE)
    return `Your ignore list is too big (max ${MAX_IGNORE}), remove a user to be able to add a new one.`;
  if (list.includes(target)) return `${target} is already on your ignore list on ${host}`;
  const next = [...list, target];
  save(next);
  return `Added ${target} to your ignore list on ${host} (total: ${next.length})`;
}
