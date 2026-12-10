/**
 * The pieces every chat shares (the lobby's, a table's, a tournament's and the game's log and chat): a line as a
 * caption over its message with a left rule in the speaker's colour, the message box, and a feed that draws its
 * newest lines and stays at the newest while the reader is there.
 */
import clsx from 'clsx';
import { Send } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref, type UIEvent } from 'react';
import { RichText } from '@/components/mtg/RichText';
import { sectionLabel } from '@/components/ui/classes';
import { cx, Tooltip } from '@/components/ui/primitives';

/** someone's colour in a chat or log: you in your own (Preferences), everyone else in a quiet slate */
export function actorColor(name: string, me: string | null, mine: string): string {
  return name === me ? mine : '#9EAAC0';
}

/** line breaks (and spaces) the server puts before or after a message, e.g. the match score's blank lines; they
 * would only pad the line */
const EDGE_BREAKS = /^(?:\s|<br\s*\/?>)+|(?:\s|<br\s*\/?>)+$/gi;

/** a line's caption: a section label, a size smaller */
const CAPTION = cx(sectionLabel, 'text-[10px]');

/**
 * One chat or log line: a small caps caption ("21:14 · Mizzix", "Turn 7 · Mizzix") over the message, set off by a
 * left rule tinted in the speaker's colour (quiet when there is none).
 */
export function ChatLine({
  caption,
  color,
  className,
  text,
  children,
}: {
  /** the caption's parts, joined by dots; empty parts are left out */
  caption: (string | null | undefined | false)[];
  color: string | null;
  /** the message's own style */
  className: string;
  text: string;
  /** under the message (a request's answers) */
  children?: ReactNode;
}) {
  const parts = caption.filter(Boolean);
  return (
    <div
      className="my-1 border-l-2 border-white/10 py-0.5 pl-2"
      style={color ? { borderColor: `color-mix(in srgb, ${color} 55%, transparent)` } : undefined}
    >
      {parts.length ? (
        <div className={CAPTION}>
          {parts.map((part, i) => (
            <span key={i}>
              {i ? <span className="mx-1 opacity-60">·</span> : null}
              {part}
            </span>
          ))}
        </div>
      ) : null}
      <p className={className}>
        <RichText text={text.replace(EDGE_BREAKS, '')} />
      </p>
      {children}
    </div>
  );
}

/** The message box under a chat: Enter (or the send button) sends, and the box empties once the message is sent. */
export function ChatComposer({
  onSend,
  placeholder,
  disabled,
  inputRef,
  className,
}: {
  /** whether the message went out (the box keeps it otherwise) */
  onSend: (text: string) => boolean;
  placeholder: string;
  disabled?: boolean;
  inputRef?: Ref<HTMLInputElement>;
  /** the form's frame (padding) */
  className: string;
}) {
  const [draft, setDraft] = useState('');
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const text = draft.trim();
        if (text && onSend(text)) setDraft('');
      }}
      className={clsx('flex items-center gap-1.5 border-t border-line', className)}
    >
      <input
        ref={inputRef}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={placeholder}
        aria-label="Chat message"
        disabled={disabled}
        className="h-8 min-w-0 flex-1 rounded-sm bg-bg-0/60 px-2.5 text-[13px] text-fg shadow-[inset_0_0_0_1px_var(--color-line)] outline-none placeholder:text-fg-muted focus:shadow-[inset_0_0_0_1px_var(--color-accent)] disabled:opacity-50"
      />
      <Tooltip content="Send (Enter)">
        <button
          type="submit"
          aria-label="Send"
          disabled={!draft.trim()}
          className="flex size-8 items-center justify-center rounded-sm text-fg-2 transition-colors enabled:hover:bg-white/6 enabled:hover:text-fg disabled:opacity-40"
        >
          <Send className="size-4" />
        </button>
      </Tooltip>
    </form>
  );
}

/** a feed's lines drawn at first, and how many more each time the reader nears the oldest drawn */
const FEED_PAGE = 100;

/**
 * A feed (a log or chat, up to a thousand lines of different heights): it draws only its newest lines, and earlier
 * ones as the reader scrolls up to them (`earlier` marks the spot and goes first in the box). It follows its newest
 * line while the reader is at (or within a line of) the bottom; while they read back, what they are reading stays
 * where it is as lines come and go around it. `view` names what is shown (e.g. the tab): a new view starts from the
 * newest lines again. `enabled` false leaves the box alone (it shows something else).
 */
export function useFeed<T extends { id: number }>(lines: T[], view: string, enabled = true) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  // the line at the top of the box as the reader left it, and how far below the box's top its top was
  const anchor = useRef<{ line: Element; offset: number } | null>(null);
  const [drawn, setDrawn] = useState({ view, count: FEED_PAGE });
  const count = drawn.view === view ? drawn.count : FEED_PAGE;
  if (drawn.view !== view) setDrawn({ view, count });
  const shown = lines.length > count ? lines.slice(-count) : lines;
  const more = lines.length > shown.length;
  const newest = shown.at(-1)?.id;

  const followed = useRef(newest);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const arrived = newest !== followed.current;
    followed.current = newest;
    if (stick.current) {
      // a new line with the reader back at the newest: the earlier lines drawn for reading back can go
      if (arrived && count > FEED_PAGE) setDrawn({ view, count: FEED_PAGE });
      el.scrollTop = el.scrollHeight;
      return;
    }
    const kept = anchor.current;
    if (kept?.line.isConnected)
      el.scrollTop += kept.line.getBoundingClientRect().top - el.getBoundingClientRect().top - kept.offset;
  }, [view, newest, count, enabled]);

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    const target = sentinel.current;
    if (!root || !target || !enabled) return;
    // a new observer reports at once, so a sentinel still in reach after a page loads loads the next
    const observer = new IntersectionObserver(
      (seen) => {
        if (seen.some((e) => e.isIntersecting))
          setDrawn((d) => (d.view === view ? { view, count: d.count + FEED_PAGE } : d));
      },
      { root, rootMargin: '600px 0px 0px 0px' },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [view, count, more, enabled]);

  const onScroll = (e: UIEvent<HTMLElement>) => {
    if (!enabled) return;
    const el = e.currentTarget;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    anchor.current = stick.current ? null : topLine(el);
  };
  const earlier = more ? <div ref={sentinel} aria-hidden className="h-px" /> : null;
  return { ref, onScroll, shown, earlier };
}

/** the first child of a scrolled box still showing at its top, and where it is (by halving: children are in order) */
function topLine(el: HTMLElement): { line: Element; offset: number } | null {
  const children = el.children;
  const top = el.getBoundingClientRect().top;
  let lo = 0;
  let hi = children.length - 1;
  if (hi < 0) return null;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (children[mid]!.getBoundingClientRect().bottom > top) hi = mid;
    else lo = mid + 1;
  }
  const line = children[lo]!;
  return { line, offset: line.getBoundingClientRect().top - top };
}
