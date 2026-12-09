/**
 * Right rail: the stack (top first, §2.2 step 6), zones, game log, chat and card hints as tabs. New stack items bring
 * the Stack tab forward; the log is one feed with game events and chat distinguished by weight, not boxes. The whole
 * rail can be minimised to a strip of icons (stack count, unread chat).
 */
import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import {
  Layers,
  LayoutGrid,
  Lightbulb,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  ScrollText,
  type LucideIcon,
} from 'lucide-react';
import { memo, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { actorColor, ChatComposer, ChatLine, useFeed } from '@/components/chat/Chat';
import { Tooltip } from '@/components/ui/primitives';
import { clockTime } from '@/lib/time';
import { useGameLog, type GameSession, type LogEntry } from '@/state/games';
import { usePrefs } from '@/state/prefs';
import { sendChatMessage } from '@/state/chatSend';
import { withoutActor } from '@/state/logActor';
import { StackItem } from './cards';
import { CardHintsView } from './CardHints';
import { stackTopFirst, type Highlighting } from './model';
import { useTable, type SidePanelTab as Tab } from './table-store';
import { zoneOptions, ZonesView } from './ZoneWindows';

/** the tabs, in the header's order; Stack and Zones are named beside their icons, the others by tooltips */
const TABS: { key: Tab; label: string; Icon: LucideIcon; named: boolean }[] = [
  { key: 'stack', label: 'Stack', Icon: Layers, named: true },
  { key: 'zones', label: 'Zones', Icon: LayoutGrid, named: true },
  { key: 'game', label: 'Log', Icon: ScrollText, named: false },
  { key: 'chat', label: 'Chat', Icon: MessageSquare, named: false },
  { key: 'hints', label: 'Card hints', Icon: Lightbulb, named: false },
];
/** the minimised rail's order */
const RAIL: Tab[] = ['stack', 'zones', 'hints', 'game', 'chat'];

const isChat = (e: LogEntry) => e.type !== 'GAME' && e.type !== 'STATUS' && e.type !== 'USER_INFO';

export function SidePanel({
  session,
  hl,
  chatInput,
}: {
  session: GameSession;
  hl: Highlighting;
  chatInput: Ref<HTMLInputElement>;
}) {
  const collapsed = usePrefs((s) => s.sidePanelCollapsed);
  const setPref = usePrefs((s) => s.set);
  const mine = usePrefs((s) => s.myColor);
  const log = useGameLog(session.gameId);
  const stack = stackTopFirst(session.game);
  const tab = useTable((s) => s.sideTab);
  const setTab = useTable((s) => s.setSideTab);

  // Something new on the stack brings its tab forward so it is never missed; once the stack empties the panel
  // goes back to whatever was showing before. Before paint, so the old tab never shows.
  const seenStack = useRef<number | null>(null);
  const before = useRef<Tab>('game');
  useLayoutEffect(() => {
    const seen = seenStack.current;
    seenStack.current = stack.length;
    const current = useTable.getState().sideTab;
    if (seen === null) {
      // a table that opens with something on the stack shows it
      if (stack.length) setTab('stack');
    } else if (stack.length > seen && current !== 'stack') {
      before.current = current;
      setTab('stack');
    } else if (stack.length !== seen && stack.length === 0 && current === 'stack') setTab(before.current);
  }, [stack.length, setTab]);

  // chat that arrived while it was out of view
  const chatCount = log.filter(isChat).length;
  const [seenChat, setSeenChat] = useState(chatCount);
  const chatVisible = !collapsed && tab === 'chat';
  if (chatVisible && seenChat !== chatCount) setSeenChat(chatCount);
  const unread = Math.max(0, chatCount - seenChat);

  const open = (next: Tab) => {
    setTab(next);
    setPref('sidePanelCollapsed', false);
  };

  const windows = useTable((s) => s.windows);
  const zoneView = useTable((s) => s.zoneView);
  const feed = tab === 'game' || tab === 'chat';
  const me = session.game?.players.find((p) => p.playerId === session.playerId)?.name ?? null;
  const entries = feed ? log.filter((e) => (tab === 'game' ? e.type === 'GAME' : e.type !== 'GAME')) : [];
  const scroller = useFeed(entries, tab, feed);
  const count = (key: Tab) =>
    key === 'stack' ? stack.length || null : key === 'chat' && tab !== 'chat' ? unread || null : null;

  // minimised: a slim column of icons down the right edge
  const rail = (
    <aside
      aria-label="Stack, log and chat (minimised)"
      className="flex h-full w-12 shrink-0 flex-col items-center gap-1 border-l border-line bg-bg-1/70 py-2.5"
    >
      <RailButton label="Show panel" onClick={() => setPref('sidePanelCollapsed', false)}>
        <PanelRightOpen />
      </RailButton>
      <span aria-hidden className="my-1 h-px w-6 bg-line" />
      {RAIL.map((key) => {
        const { label, Icon } = TABS.find((t) => t.key === key)!;
        const badge = key === 'stack' ? stack.length || null : key === 'chat' ? unread || null : null;
        return (
          <RailButton
            key={key}
            label={
              key === 'stack'
                ? `Stack · ${stack.length}`
                : key === 'chat' && unread
                  ? `Chat · ${unread} new`
                  : label
            }
            onClick={() => open(key)}
            badge={badge}
            hot={key === 'stack'}
          >
            <Icon />
          </RailButton>
        );
      })}
    </aside>
  );
  if (collapsed) return rail;

  return (
    <aside className="flex h-full min-h-0 w-[316px] shrink-0 flex-col border-l border-line bg-bg-1/70 p-2.5">
      <section aria-label="Stack, game log and chat" className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <header role="tablist" className="flex items-center gap-0.5 border-b border-line px-1 py-1.5">
          {TABS.map(({ key, label, Icon, named }) => {
            const n = count(key);
            const button = (
              <button
                key={key}
                aria-label={named ? undefined : label}
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={clsx(
                  'relative flex h-7 min-w-7 shrink-0 items-center justify-center gap-1 rounded-sm px-1.5 text-2xs font-medium transition-colors',
                  tab === key ? 'bg-bg-3 text-fg' : 'text-fg-muted hover:text-fg',
                )}
              >
                <Icon className="size-4" />
                {named ? label : null}
                {/* the stack count sits inline (it is the tab's content); unread chat is a corner notification */}
                {n ? (
                  <span
                    aria-label={key === 'chat' ? `${n} new` : undefined}
                    className={clsx(
                      'tabular flex items-center justify-center rounded-full font-bold',
                      key === 'stack'
                        ? 'h-4 min-w-4 bg-accent px-1 text-[10px] text-on-accent'
                        : 'absolute -top-1.5 -right-1.5 h-3.5 min-w-3.5 bg-info px-[3px] text-[9px] text-bg-0 ring-2 ring-bg-1',
                    )}
                  >
                    {n}
                  </span>
                ) : null}
              </button>
            );
            return named ? (
              button
            ) : (
              <Tooltip key={key} content={label}>
                {button}
              </Tooltip>
            );
          })}
          <span aria-hidden className="mr-1 ml-auto h-4 w-px shrink-0 bg-line" />
          <Tooltip content="Minimise panel">
            <button
              type="button"
              aria-label="Minimise panel"
              onClick={() => setPref('sidePanelCollapsed', true)}
              className="flex size-7 shrink-0 items-center justify-center rounded-sm text-fg-muted transition-colors hover:bg-white/6 hover:text-fg"
            >
              <PanelRightClose className="size-4" />
            </button>
          </Tooltip>
        </header>
        <div
          ref={scroller.ref}
          onScroll={scroller.onScroll}
          className={clsx(
            'min-h-0 flex-1 overflow-y-auto select-text',
            feed ? 'px-2.5 py-2 text-[12.5px] leading-relaxed' : 'p-2',
          )}
        >
          {tab === 'stack' ? (
            stack.length ? (
              <ol aria-label="Stack, top first" className="flex flex-col gap-1">
                <AnimatePresence initial={false}>
                  {stack.map((card, i) => (
                    <motion.li
                      key={card.id}
                      layout
                      initial={{ opacity: 0, x: 24 }}
                      animate={{ opacity: 1, x: 0 }}
                      exit={{ opacity: 0, x: -16, transition: { duration: 0.16 } }}
                      transition={{ duration: 0.3, ease: [0.05, 0.7, 0.1, 1] }}
                    >
                      <StackItem
                        gameId={session.gameId}
                        card={card}
                        marks={hl.marks(card.id, 'STACK')}
                        index={i}
                      />
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ol>
            ) : (
              <p className="px-1 py-6 text-center text-xs text-fg-muted">The stack is empty.</p>
            )
          ) : tab === 'zones' ? (
            <ZonesView
              gameId={session.gameId}
              hl={hl}
              options={zoneOptions(session.game, windows, session.playerId)}
              selected={zoneView}
              onSelect={(id) => useTable.setState({ zoneView: id })}
            />
          ) : tab === 'hints' ? (
            session.game ? (
              <CardHintsView game={session.game} />
            ) : null
          ) : (
            <>
              {scroller.earlier}
              {scroller.shown.map((entry) => (
                <LogLine key={entry.id} entry={entry} me={me} mine={mine} />
              ))}
            </>
          )}
        </div>
        {session.chatId ? (
          <ChatComposer
            inputRef={chatInput}
            onSend={(text) => !!session.chatId && sendChatMessage(session.chatId, text)}
            placeholder="Message  (F12)"
            // as far below the log's line as the panel's foot is below it
            className="px-1.5 pt-2.5"
          />
        ) : null}
      </section>
    </aside>
  );
}

function RailButton({
  label,
  onClick,
  badge,
  hot,
  children,
}: {
  label: string;
  onClick: () => void;
  badge?: number | null;
  /** accent badge (stack) instead of the quiet one */
  hot?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip content={label} side="left">
      <button
        type="button"
        aria-label={label}
        onClick={onClick}
        className="relative flex size-9 items-center justify-center rounded-md text-fg-2 transition-colors hover:bg-white/6 hover:text-fg [&>svg]:size-4"
      >
        {children}
        {badge ? (
          <span
            className={clsx(
              'tabular absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold',
              hot ? 'bg-accent text-on-accent' : 'bg-info text-bg-0',
            )}
          >
            {badge}
          </span>
        ) : null}
      </button>
    </Tooltip>
  );
}

/**
 * One line of the log or chat (memo: lines never change once received). Game events read "Turn 7 · Mizzix" over what
 * happened; chat "21:14 · Mizzix" over the message; the rule beside each is in that player's colour.
 */
const LogLine = memo(function LogLine({
  entry,
  me,
  mine,
}: {
  entry: LogEntry;
  me: string | null;
  /** your colour (Preferences) */
  mine: string;
}) {
  if (entry.type === 'GAME') {
    const actor = entry.actor?.name ?? null;
    return (
      <ChatLine
        caption={[entry.turnInfo?.replace(/^T/, 'Turn '), actor]}
        color={actor ? actorColor(actor, me, mine) : null}
        className="text-fg-2"
        text={withoutActor(entry.message, entry.actor)}
      />
    );
  }
  const system = entry.type === 'STATUS' || entry.type === 'USER_INFO';
  const speaker = system ? null : entry.username;
  return (
    <ChatLine
      caption={[
        clockTime(entry.time),
        entry.type.startsWith('WHISPER') ? 'Whisper' : null,
        speaker ? (entry.type === 'WHISPER_TO' ? `to ${speaker}` : speaker) : null,
      ]}
      color={speaker ? actorColor(speaker, me, mine) : null}
      className={system ? 'text-xs text-fg-muted italic' : 'text-fg'}
      text={entry.message}
    />
  );
});
