/**
 * Right rail: the stack (top first, §2.2 step 6), zones, game log, chat, card hints and notifications as tabs, and
 * while the game asks you to pick among cards a temporary tab for them (ChoiceCards) that opens itself. Notifications
 * hold what waits on you: other players' requests (answered there) and messages for you alone or from the server
 * (dismissed there, read in the log either way). New stack items bring
 * the Stack tab forward; the log is one feed with game events and chat distinguished by weight, not boxes. The whole
 * rail can be minimised to a strip of icons (stack count, unread chat).
 */
import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  Layers,
  LayoutGrid,
  Lightbulb,
  MessageSquare,
  PanelRightClose,
  PanelRightOpen,
  ScrollText,
  X,
  type LucideIcon,
} from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { UserRequestMessage } from '@/bridge/types';
import { ChatComposer, ChatLine } from '@/components/chat/Chat';
import { actorColor, useFeed } from '@/components/chat/feed';
import { Button, Tooltip } from '@/components/ui/primitives';
import { answerRequest, requestButtons, requestText } from '@/features/shell/requests';
import { requestTime, useApp } from '@/state/app';
import { clockTime } from '@/lib/time';
import { useCatalogReady } from '@/state/catalog';
import { useGameLog, useGames, type GameSession, type LogEntry } from '@/state/games';
import { usePrefs } from '@/state/prefs';
import { sendChatMessage } from '@/state/chatSend';
import { withoutActor } from '@/state/logActor';
import { StackItem } from './cards';
import { CardHintsView } from './CardHints';
import { ChoiceCardsView } from './ChoiceCards';
import { choiceKey, choiceTab } from './choiceTab';
import { stackTopFirst, type Highlighting } from './model';
import { useTable, type SidePanelTab as Tab } from './table-store';
import { ZonesView } from './ZoneWindows';
import { zoneOptions } from './zoneOptions';

/** the tabs, in the header's order: icons, named by tooltips */
const TABS: { key: Tab; label: string; Icon: LucideIcon }[] = [
  { key: 'stack', label: 'Stack', Icon: Layers },
  { key: 'zones', label: 'Zones', Icon: LayoutGrid },
  { key: 'game', label: 'Log', Icon: ScrollText },
  { key: 'chat', label: 'Chat', Icon: MessageSquare },
  { key: 'alerts', label: 'Notifications', Icon: Bell },
  { key: 'hints', label: 'Card hints', Icon: Lightbulb },
];
/** the minimised rail's order */
const RAIL: Tab[] = ['stack', 'zones', 'hints', 'game', 'chat', 'alerts'];

/** a message the server sent you alone, or a server message: read in the log, among the game's lines */
const isNote = (e: LogEntry) => e.type === 'PERSONAL' || e.type === 'SERVER';
const inLog = (e: LogEntry) => e.type === 'GAME' || isNote(e);
/** a note still in the notifications (until dismissed) */
const isAlert = (e: LogEntry) => isNote(e) && !e.closed;
const isChat = (e: LogEntry) => !inLog(e) && e.type !== 'STATUS' && e.type !== 'USER_INFO';
/** a chat line you sent (or a local command's answer to you, which has no name) */
const isOwn = (e: LogEntry, me: string | null) => e.username === '' || (!!me && e.username === me);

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
    } else if (stack.length > seen && current !== 'stack' && current !== 'choose') {
      before.current = current;
      setTab('stack');
    } else if (stack.length !== seen && stack.length === 0 && current === 'stack') setTab(before.current);
  }, [stack.length, setTab]);

  // a choice among cards opens its own tab, first in the row (the panel too, if it was minimised), and keeps it while
  // the choice lasts (showZone); when it is answered the tab goes and the panel shows what it showed before
  const choosing = choiceTab(session);
  const choiceId = choiceKey(session);
  const beforeChoice = useRef<{ tab: Tab; collapsed: boolean } | null>(null);
  useLayoutEffect(() => {
    const current = useTable.getState().sideTab;
    if (choiceId !== null) {
      if (!beforeChoice.current) {
        beforeChoice.current = { tab: current, collapsed: usePrefs.getState().sidePanelCollapsed };
        if (beforeChoice.current.collapsed) setPref('sidePanelCollapsed', false);
      }
      setTab('choose');
    } else if (beforeChoice.current) {
      const { tab: back, collapsed: wasCollapsed } = beforeChoice.current;
      beforeChoice.current = null;
      if (current === 'choose') setTab(back === 'choose' ? 'game' : back);
      if (wasCollapsed) setPref('sidePanelCollapsed', true);
    } else if (current === 'choose') setTab('game');
  }, [choiceId, setTab, setPref]);
  const tabs = choosing ? [{ key: 'choose' as Tab, ...choosing }, ...TABS] : TABS;

  // chat that arrived while it was out of view
  const me = session.game?.players.find((p) => p.playerId === session.playerId)?.name ?? null;
  // your own lines (and the answers to your own \ignore commands) are read as you send them: never new
  const unread = useUnseen(
    log.filter((e) => isChat(e) && !isOwn(e, me)).length,
    !collapsed && tab === 'chat',
  );

  const open = (next: Tab) => {
    setTab(next);
    setPref('sidePanelCollapsed', false);
  };

  // another player's request in this game (to see your hand, to roll back): answered in the notifications, which
  // come forward (the panel too, if minimised) unless a choice is open, when their tab counts it instead
  const requests = useApp(useShallow((s) => s.userRequests.filter((r) => r.gameId === session.gameId)));
  useEffect(() => {
    useApp.setState({ requestsInChat: session.gameId });
    return () => useApp.setState({ requestsInChat: null });
  }, [session.gameId]);
  // as a choice's tab does: the panel as it was comes back once every request is answered (the tab only if the
  // notifications still show)
  const seenRequests = useRef(0);
  const beforeRequest = useRef<{ tab: Tab; collapsed: boolean } | null>(null);
  useLayoutEffect(() => {
    const current = useTable.getState().sideTab;
    if (requests.length > seenRequests.current && current !== 'choose') {
      beforeRequest.current ??= { tab: current, collapsed: usePrefs.getState().sidePanelCollapsed };
      setTab('alerts');
      setPref('sidePanelCollapsed', false);
    } else if (!requests.length && beforeRequest.current) {
      const { tab: back, collapsed: wasCollapsed } = beforeRequest.current;
      beforeRequest.current = null;
      if (current === 'alerts') setTab(back);
      if (wasCollapsed) setPref('sidePanelCollapsed', true);
    }
    seenRequests.current = requests.length;
  }, [requests.length, setTab, setPref]);
  const alerts = log.filter(isAlert);
  // a notification is read once the tab has shown it, answered or dismissed or not
  const unseenAlerts = useUnseenOf(
    [...requests.map(requestKey), ...alerts.map((e) => `n:${e.id}`)],
    !collapsed && tab === 'alerts',
  );
  /** what came to a tab while it was out of view: chat, notifications */
  const unreadOf = (key: Tab) => (key === 'chat' ? unread : key === 'alerts' ? unseenAlerts : 0) || null;

  const windows = useTable((s) => s.windows);
  // other players' hands and looked-at cards come as set and number only: the card database names them
  useCatalogReady(
    !!Object.keys(session.game?.watchedHands ?? {}).length || windows.some((w) => w.kind === 'lookedAt'),
  );
  const zoneView = useTable((s) => s.zoneView);
  const feed = tab === 'game' || tab === 'chat';
  const entries = feed ? log.filter((e) => (tab === 'game' ? inLog(e) : !inLog(e))) : [];
  // the lines you have seen in each feed (all there were when the table opened, then each as its feed shows it): as a
  // feed comes into view the ones you haven't seen rise in, one after another, and any that come while it shows rise
  // in as they arrive
  // (one record for the table's life, filled in after each render: it changes nothing drawn until a feed opens)
  const [seen] = useState(() => ({
    game: new Set(log.filter(inLog).map((e) => e.id)),
    chat: new Set(log.filter((e) => !inLog(e)).map((e) => e.id)),
  }));
  const seenHere = tab === 'game' || tab === 'chat' ? seen[tab] : null;
  const [opened, setOpened] = useState(() => openedFeed(tab, entries, seenHere));
  if (opened.tab !== tab) setOpened(openedFeed(tab, entries, seenHere));
  const { old, intro } = opened.tab === tab ? opened : openedFeed(tab, entries, seenHere);
  useEffect(() => {
    if (seenHere && !collapsed) for (const e of entries) seenHere.add(e.id);
    // what you post rises in if the chat shows (it comes while it is open), and is seen either way
    for (const e of log) if (isChat(e) && isOwn(e, me)) seen.chat.add(e.id);
  });
  const scroller = useFeed(entries, tab, feed);
  const count = (key: Tab) => (key === 'stack' ? stack.length || null : key === tab ? null : unreadOf(key));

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
        const badge = key === 'stack' ? stack.length || null : unreadOf(key);
        return (
          <RailButton
            key={key}
            label={key === 'stack' ? `Stack · ${stack.length}` : badge ? `${label} · ${badge} new` : label}
            onClick={() => open(key)}
            badge={badge}
            hot={key === 'stack' || key === 'alerts'}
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
          {tabs.map(({ key, label, Icon }) => {
            const n = count(key);
            const button = (
              <button
                key={key}
                aria-label={label}
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={clsx(
                  'relative flex h-7 min-w-7 shrink-0 items-center justify-center gap-1 rounded-sm px-1.5 text-2xs font-medium transition-colors',
                  // the choice's tab is gold: it is there only while the game waits on it
                  key === 'choose'
                    ? tab === key
                      ? 'bg-accent/15 text-accent shadow-[inset_0_0_0_1px_rgb(226_179_86/0.6)]'
                      : 'text-accent hover:bg-accent/10'
                    : tab === key
                      ? 'bg-bg-3 text-fg'
                      : 'text-fg-muted hover:text-fg',
                )}
              >
                <Icon className="size-4" />
                {/* a count beside the icon: the stack's and the notifications' in gold, new chat in blue */}
                {n ? (
                  <span
                    aria-label={key === 'stack' ? undefined : `${n} new`}
                    className={clsx(
                      'tabular flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold',
                      key === 'stack' || key === 'alerts' ? 'bg-accent text-on-accent' : 'bg-info text-bg-0',
                    )}
                  >
                    {n}
                  </span>
                ) : null}
              </button>
            );
            return (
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
              <EmptyTab icon={<Layers />} text="The stack is empty." />
            )
          ) : tab === 'choose' ? (
            <ChoiceCardsView key={choiceId ?? ''} session={session} />
          ) : tab === 'zones' ? (
            <ZonesView
              gameId={session.gameId}
              hl={hl}
              options={zoneOptions(session.game, windows, session.playerId)}
              selected={zoneView}
              onSelect={(id) => useTable.setState({ zoneView: id })}
            />
          ) : tab === 'alerts' ? (
            <Notifications
              requests={requests}
              notes={alerts}
              me={me}
              mine={mine}
              onDismiss={(id) => useGames.getState().closeNote(session.gameId, id)}
            />
          ) : tab === 'hints' ? (
            session.game ? (
              <CardHintsView game={session.game} />
            ) : null
          ) : tab === 'game' && !entries.length ? (
            <EmptyTab icon={<ScrollText />} text="Nothing has happened yet." />
          ) : tab === 'chat' && !entries.length ? (
            <EmptyTab icon={<MessageSquare />} text="No messages yet." />
          ) : (
            <>
              {scroller.earlier}
              {scroller.shown.map((entry) => (
                // a line that comes while the feed is open rises in
                <div
                  key={entry.id}
                  className={!old.has(entry.id) ? 'animate-rise-in' : undefined}
                  style={riseDelay(intro.indexOf(entry.id))}
                >
                  <LogLine entry={entry} me={me} mine={mine} />
                </div>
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

/**
 * A request in the notifications (USER_REQUEST_DIALOG): its message over its buttons, each answering with its
 * PlayerAction as the old client's dialog did; the rule gold, kept until it is answered.
 */
function RequestLine({ request }: { request: UserRequestMessage }) {
  return (
    <ChatLine
      caption={['Request', request.relatedUserName]}
      color="var(--color-accent)"
      className="text-fg [&_b]:font-semibold"
      text={requestText(request).message}
    >
      <div className="mt-1.5 mb-0.5 flex gap-1.5">
        {requestButtons(request).map(([text, action], i) => (
          <Button
            key={text}
            size="sm"
            variant={i === 0 ? 'primary' : 'secondary'}
            // the first button (Accept) is the main one, on the right, as in every dialog
            className={clsx('flex-1', i === 0 && 'order-last')}
            onClick={() => answerRequest(request, action)}
          >
            {text}
          </Button>
        ))}
      </div>
    </ChatLine>
  );
}

/** a tab with nothing in it: its icon, faint, over a word on it */
function EmptyTab({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-xs text-fg-muted [&>svg]:size-5 [&>svg]:opacity-60">
      {icon}
      <p>{text}</p>
    </div>
  );
}

/** a feed coming into view: the lines you had seen in it, and the ones you hadn't, which rise in */
function openedFeed(tab: Tab, entries: LogEntry[], seen: ReadonlySet<number> | null) {
  const fresh = entries.filter((e) => !seen?.has(e.id)).map((e) => e.id);
  return {
    tab,
    old: new Set(entries.filter((e) => seen?.has(e.id)).map((e) => e.id)),
    intro: fresh.slice(-MAX_INTRO),
  };
}

/** at most this many unseen lines rise in one after another as a feed opens (any more just show) */
const MAX_INTRO = 6;

/** the nth of a feed's opening lines rises a beat after the one before it (hidden until then) */
const riseDelay = (n: number) =>
  n > 0 ? { animationDelay: `${n * 60}ms`, animationFillMode: 'backwards' as const } : undefined;

/**
 * The notifications, oldest first and the newest at the bottom (the tab scrolls to each as it comes): requests waiting
 * on your answer and messages for you alone and the server's, each message dismissed with its ×; each grows in and
 * folds away.
 */
function Notifications({
  requests,
  notes,
  me,
  mine,
  onDismiss,
}: {
  requests: UserRequestMessage[];
  notes: LogEntry[];
  me: string | null;
  mine: string;
  onDismiss: (id: number) => void;
}) {
  const end = useRef<HTMLSpanElement>(null);
  const total = requests.length + notes.length;
  const shown = useRef(total);
  useEffect(() => {
    const grew = total > shown.current;
    shown.current = total;
    if (!grew) return;
    // once the new one has grown in (fold), so the scroll reaches its foot
    const later = window.setTimeout(
      () => end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }),
      260,
    );
    return () => window.clearTimeout(later);
  }, [total]);
  const fold = {
    initial: { height: 0, opacity: 0 },
    animate: { height: 'auto', opacity: 1 },
    exit: { height: 0, opacity: 0 },
    transition: { duration: 0.24, ease: [0.2, 0, 0, 1] as const },
  };
  if (!total) return <EmptyTab icon={<Bell />} text="Nothing waiting." />;
  // in the order they came (a message's time is when it reached the log)
  const items = [
    ...requests.map((r) => ({ at: requestTime(r), request: r, note: null })),
    ...notes.map((e) => ({ at: e.time ? Date.parse(e.time) : 0, request: null, note: e })),
  ].sort((a, b) => a.at - b.at);
  return (
    <div className="flex flex-col px-0.5 text-[12.5px] leading-relaxed">
      <AnimatePresence initial={false}>
        {items.map(({ request, note }) =>
          request ? (
            <motion.div key={requestKey(request)} {...fold} className="shrink-0 overflow-hidden">
              <RequestLine request={request} />
            </motion.div>
          ) : (
            <motion.div key={note!.id} {...fold} className="shrink-0 overflow-hidden">
              <div className="relative pr-7">
                <LogLine entry={note!} me={me} mine={mine} />
                <Tooltip content="Dismiss">
                  <button
                    type="button"
                    aria-label="Dismiss"
                    onClick={() => onDismiss(note!.id)}
                    className="absolute top-1 right-0 flex size-6 items-center justify-center rounded-sm text-fg-muted transition-colors hover:bg-white/6 hover:text-fg"
                  >
                    <X className="size-3.5" />
                  </button>
                </Tooltip>
              </div>
            </motion.div>
          ),
        )}
      </AnimatePresence>
      <span ref={end} />
    </div>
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
  // a message for you alone ("Turn 7 · Only you"), or the server's to everyone ("21:14 · Server"): a tinted rule
  if (isNote(entry)) {
    const personal = entry.type === 'PERSONAL';
    return (
      <ChatLine
        caption={
          personal ? [entry.turnInfo?.replace(/^T/, 'Turn '), 'Only you'] : [clockTime(entry.time), 'Server']
        }
        color={personal ? 'var(--color-info)' : 'var(--color-warning)'}
        className="text-fg"
        text={entry.message}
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

/** one request, for as long as it waits */
const requestKey = (r: UserRequestMessage) => `r:${r.relatedUserId}:${r.message}`;

/** how many of `keys` haven't been in view yet: all are seen whenever it is `visible` */
function useUnseenOf(keys: string[], visible: boolean): number {
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const fresh = keys.filter((k) => !seen.has(k));
  if (visible && fresh.length) setSeen(new Set([...seen, ...fresh]));
  return visible ? 0 : fresh.length;
}

/** how many of `count` came while out of view: all are seen whenever it is `visible` */
function useUnseen(count: number, visible: boolean): number {
  const [seen, setSeen] = useState(count);
  if (visible && seen !== count) setSeen(count);
  return Math.max(0, count - seen);
}
