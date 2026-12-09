import { create } from 'zustand';
import { session } from '@/bridge/client';
import type { ChatMessage } from '@/bridge/types';

/** Non-game chats (lobby, table, tournament): messages by chat id; unknown chats are dropped like the old client. */
interface ChatsState {
  messages: Record<string, (ChatMessage & { id: number })[]>;
  open: (chatId: string) => void;
  close: (chatId: string) => void;
  append: (chatId: string, message: ChatMessage) => void;
  reset: () => void;
}

let nextId = 1;

export const useChats = create<ChatsState>()((set) => ({
  messages: {},
  open: (chatId) => set((s) => (s.messages[chatId] ? s : { messages: { ...s.messages, [chatId]: [] } })),
  close: (chatId) =>
    set((s) => {
      const messages = { ...s.messages };
      delete messages[chatId];
      return { messages };
    }),
  append: (chatId, message) =>
    set((s) => {
      const list = s.messages[chatId];
      if (!list) return s;
      return { messages: { ...s.messages, [chatId]: [...list.slice(-499), { ...message, id: nextId++ }] } };
    }),
  reset: () => set({ messages: {} }),
}));

/** Shows a chat panel and joins the chat on the server (its messages arrive from then on). */
export async function joinChat(chatId: string): Promise<void> {
  useChats.getState().open(chatId);
  await session('joinChat', chatId);
}

/** Leaves the chat on the server (a failure is ignored) and drops its panel. */
export function leaveChat(chatId: string): void {
  void session('leaveChat', chatId).catch(() => undefined);
  useChats.getState().close(chatId);
}
