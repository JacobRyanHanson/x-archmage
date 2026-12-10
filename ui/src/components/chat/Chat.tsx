/**
 * The pieces every chat shares (the lobby's, a table's, a tournament's and the game's log and chat): a line as a
 * caption over its message with a left rule in the speaker's colour, the message box, and (feed.tsx) a feed that
 * draws its newest lines and stays at the newest while the reader is there.
 */
import clsx from 'clsx';
import { Send } from 'lucide-react';
import { useState, type ReactNode, type Ref } from 'react';
import { RichText } from '@/components/mtg/RichText';
import { cx, sectionLabel } from '@/components/ui/classes';
import { Tooltip, WhyDisabled } from '@/components/ui/primitives';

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
  disabledReason,
  inputRef,
  className,
}: {
  /** whether the message went out (the box keeps it otherwise) */
  onSend: (text: string) => boolean;
  placeholder: string;
  disabled?: boolean;
  /** while `disabled`: why, shown on the box's hover */
  disabledReason?: ReactNode;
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
      <WhyDisabled reason={disabledReason}>
        <input
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={placeholder}
          aria-label="Chat message"
          disabled={disabled}
          className="h-8 min-w-0 flex-1 rounded-sm bg-bg-0/60 px-2.5 text-[13px] text-fg shadow-[inset_0_0_0_1px_var(--color-line)] outline-none placeholder:text-fg-muted focus:shadow-[inset_0_0_0_1px_var(--color-accent)] disabled:opacity-50"
        />
      </WhyDisabled>
      <Tooltip content="Send (Enter)">
        <WhyDisabled reason={(disabled && disabledReason) || 'Type a message first'}>
          <button
            type="submit"
            aria-label="Send"
            disabled={!draft.trim()}
            className="flex size-8 items-center justify-center rounded-sm text-fg-2 transition-colors enabled:hover:bg-white/6 enabled:hover:text-fg disabled:opacity-40"
          >
            <Send className="size-4" />
          </button>
        </WhyDisabled>
      </Tooltip>
    </form>
  );
}
