/**
 * The lobby and table chats (docs/spec/client-behavior.md §8), each line a caption over the message like the game's
 * chat. The lobby's is split into "Talk" (talk, whispers, info) and "System" (status and game messages), and its
 * first message is preceded by the client's own start message; a table's is a single pane.
 */
import clsx from 'clsx';
import { memo, useState } from 'react';
import type { ChatMessage } from '@/bridge/types';
import { ChatComposer, ChatLine } from '@/components/chat/Chat';
import { actorColor, useFeed } from '@/components/chat/feed';
import { cx, sectionLabel } from '@/components/ui/classes';
import { SectionTitle } from '@/components/ui/primitives';
import { clockTime } from '@/lib/time';
import { useApp } from '@/state/app';
import { sendChatMessage } from '@/state/chatSend';
import { useChats } from '@/state/chats';
import { currentHost, usePrefs } from '@/state/prefs';
import { useLobby } from './lobby-store';

type Tab = 'talk' | 'system';
const isSystem = (m: ChatMessage) => m.messageType === 'STATUS' || m.messageType === 'GAME';
const EMPTY: (ChatMessage & { id: number })[] = [];

export function LobbyChat() {
  const chatId = useLobby((s) => s.chatId);
  return <ChatPane chatId={chatId} label="Lobby chat" placeholder="Message the lobby" split />;
}

export function ChatPane({
  chatId,
  label,
  placeholder,
  split = false,
  intro,
}: {
  chatId: string | null;
  label: string;
  placeholder: string;
  /** the lobby's Talk / System tabs and its start message */
  split?: boolean;
  /** a single pane's own start message, shown ahead of the first line (the tournament chat's) */
  intro?: string;
}) {
  const messages = useChats((s) => (chatId ? (s.messages[chatId] ?? EMPTY) : EMPTY));
  const me = useApp((s) => s.username);
  const host = usePrefs(currentHost);
  const mine = usePrefs((s) => s.myColor);
  const [tab, setTab] = useState<Tab>('talk');
  const shown = split ? messages.filter((m) => (tab === 'system') === isSystem(m)) : messages;
  const feed = useFeed(shown, `${chatId}:${tab}`);

  return (
    <section aria-label={label} className="flex min-h-0 flex-1 flex-col">
      <header
        role="tablist"
        className={clsx('flex items-center gap-1 px-3 pt-2.5 pb-1.5', !split && 'hidden')}
      >
        {(['talk', 'system'] as const).map((key) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cx(
              'h-6 rounded-sm px-2 transition-colors',
              sectionLabel,
              tab === key ? 'bg-bg-3 text-fg' : 'hover:text-fg',
            )}
          >
            {key}
          </button>
        ))}
      </header>
      <div
        ref={feed.ref}
        onScroll={feed.onScroll}
        className="min-h-0 flex-1 overflow-y-auto px-3 py-1 text-[12.5px] leading-relaxed select-text"
      >
        {feed.earlier}
        {/* the client's start message, ahead of the first line (CallbackClientImpl, TABLES chat) */}
        {split && tab === 'talk' && shown.length && !feed.earlier ? (
          <StartMessage host={host} me={me} />
        ) : null}
        {!split && intro && shown.length && !feed.earlier ? (
          <p className="my-1 border-l-2 border-accent/40 py-0.5 pl-2 text-xs text-fg-muted">{intro}</p>
        ) : null}
        {feed.shown.map((m) => (
          <Line key={m.id} message={m} me={me} mine={mine} />
        ))}
        {!shown.length ? (
          <p className="py-6 text-center text-xs text-fg-muted">
            {tab === 'talk' || !split ? 'Nobody has said anything yet.' : 'No system messages.'}
          </p>
        ) : null}
      </div>
      <ChatComposer
        onSend={(text) => !!chatId && sendChatMessage(chatId, text)}
        placeholder={placeholder}
        disabled={!chatId}
        disabledReason="The chat isn't connected yet"
        // the line above stops short of the pane's edges, as in the game's panel
        className="mx-2.5 px-1.5 py-2.5"
      />
    </section>
  );
}

/** the chat commands, as a quiet card: \\list (server), the ignore list (local) and the profanity filter */
function StartMessage({ host, me }: { host: string; me: string | null }) {
  const rows: [string, string][] = [
    ['\\list', 'Every chat command'],
    ['\\ignore', `Your ignore list on ${host}`],
    ['\\ignore name', 'Ignore a player'],
    ['\\unignore name', 'Stop ignoring them'],
    [`\\w ${me ?? 'yourName'} profanity 0|1|2`, 'Profanity filter off / on / strict'],
  ];
  return (
    <div className="my-1.5 rounded-md bg-white/[0.03] px-2.5 py-2 text-xs text-fg-muted">
      <SectionTitle as="div" className="mb-1 text-[10px]">
        Chat commands
      </SectionTitle>
      <dl className="flex flex-col gap-1">
        {rows.map(([command, meaning]) => (
          <div key={command}>
            <dt className="font-mono text-[11px] text-fg-2">{command}</dt>
            <dd className="-mt-0.5 mb-0.5">{meaning}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

// memo: a line never changes once received; the pane re-renders on each new one
const Line = memo(function Line({
  message: m,
  me,
  mine,
}: {
  message: ChatMessage;
  me: string | null;
  /** your colour (Preferences) */
  mine: string;
}) {
  const info = m.messageType === 'USER_INFO' || m.messageType === 'STATUS';
  const speaker = !info && m.username ? m.username : null;
  const clock = clockTime(m.time);
  return (
    <ChatLine
      caption={[
        // the old prefix: time, then ", <turn info>" when there is any
        clock && m.turnInfo ? `${clock}, ${m.turnInfo}` : clock,
        m.messageType === 'WHISPER_FROM'
          ? `Whisper from ${speaker}`
          : m.messageType === 'WHISPER_TO'
            ? `Whisper to ${speaker}`
            : speaker,
      ]}
      color={speaker ? actorColor(speaker, me, mine) : null}
      className={clsx(
        info ? 'text-xs text-fg-muted' : 'text-fg',
        (m.color === 'ORANGE' || m.color === 'YELLOW') && 'text-warning',
      )}
      text={m.message}
    />
  );
});
