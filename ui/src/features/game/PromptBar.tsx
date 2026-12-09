/**
 * What the game is asking and how to answer (§5), as a banner across the table just above your hand: the question
 * at the left, every button at the right on one line. One primary action, named for what it does; the active pass
 * mode is always visible and never ends silently (design brief §5). Answers lock (dimmed, inert) as soon as one is
 * used so an answer can never be sent twice (HelperPanel#clickButton).
 */
import { usePrefs } from '@/state/prefs';
import { binding, hotkeyText } from '@/state/hotkeys';
import { playSound } from '@/state/sounds';
import clsx from 'clsx';
import {
  Check,
  ChevronDown,
  ChevronsRight,
  CornerDownLeft,
  CircleSlash,
  FastForward,
  LogOut,
  Shuffle,
  Undo2,
  X,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState, type ReactElement } from 'react';
import type { PlayerView } from '@/bridge/types';
import { RichText } from '@/components/mtg/RichText';
import {
  ContextItem,
  ContextMenu,
  ContextSeparator,
  DropdownItem,
  DropdownMenu,
  DropdownSeparator,
} from '@/components/ui/menu';
import { useGames, type GameSession } from '@/state/games';
import { playerAction, sendBoolean, sendString } from './actions';
import {
  confirmSide,
  promptButtons,
  promptTone,
  secondaryText,
  stackTopFirst,
  stepLabel,
  turnText,
  type PromptButtons,
} from './model';
import { activePassMode, PASS_MODES } from './passModes';
import { useTable } from './table-store';

const AUTO_CLOSE_MS = 8000;

const AFFIRMATIVE = new Set(['Yes', 'OK', 'Done', 'Close game']);
const ANSWER_ICONS: Record<string, LucideIcon> = {
  Yes: Check,
  OK: Check,
  Done: Check,
  Keep: Check,
  No: X,
  Cancel: X,
  Mulligan: Shuffle,
  'Close game': LogOut,
};

/**
 * Keyboard entry points into the visible prompt, kept in sync with what is shown: F2/Space confirm, Enter pass,
 * Ctrl+Z undo, and `key` for the per-button keys (Esc for No/Cancel, a letter for custom answers and specials).
 */
export const promptControls: {
  confirm: () => void;
  pass: () => void;
  undo: () => void;
  key: (e: KeyboardEvent) => boolean;
} = {
  confirm: () => {},
  pass: () => {},
  undo: () => {},
  key: () => false,
};

/** every answer on the right is the same size, so they line up whatever their label: icon · label · key */
const ANSWER_SIZE =
  'flex h-8 w-32 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] font-semibold transition-colors';
/** the quiet buttons at the left of the answers (pass modes, undo) */
const UTILITY =
  'flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-fg-2 shadow-[inset_0_0_0_1px_var(--color-line-strong)] transition-colors hover:bg-white/6 hover:text-fg';

const NEGATIVE = new Set(['No', 'Cancel']);
/** letters that already mean something on the table (Q holds the zoom, H folds the hand, B your board) */
const RESERVED = new Set(['q', 'h', 'b']);

/** The first letter of the label not already taken, so custom answers (Mulligan, Keep, Suspend…) get a key too. */
function mnemonic(label: string, used: Set<string>): string | null {
  for (const ch of label.toLowerCase()) {
    if (ch >= 'a' && ch <= 'z' && !used.has(ch) && !RESERVED.has(ch)) {
      used.add(ch);
      return ch;
    }
  }
  return null;
}

type Tone = 'combat' | 'main' | 'other' | 'idle';
const TONE_LINE: Record<Tone, string> = {
  combat: 'via-danger',
  main: 'via-info',
  other: 'via-success',
  idle: 'via-white/20',
};

interface Answer {
  side: 'left' | 'right';
  label: string;
  icon: LucideIcon;
  primary: boolean;
  /** what the keycap shows: F2, Enter, Esc or a letter */
  hint: string | null;
  /** the KeyboardEvent.key this button answers to, when it is not one of the global F2/Space/Enter keys */
  key: string | null;
  onClick: () => void;
}

export function PromptBar({
  session,
  me,
  onCloseGame,
}: {
  session: GameSession;
  me: PlayerView | null;
  onCloseGame: () => void;
}) {
  const feedback = session.feedback;
  const [answered, setAnswered] = useState<number | null>(null);
  const rawTone = promptTone(session.game, feedback);
  const tone: Tone = rawTone === 'combat' || rawTone === 'main' || rawTone === 'other' ? rawTone : 'idle';
  const isPlayer = session.mode === 'play';

  useEffect(() => {
    if (feedback?.mode !== 'END') return;
    const id = window.setTimeout(onCloseGame, AUTO_CLOSE_MS);
    return () => window.clearTimeout(id);
  }, [feedback?.mode, feedback?.messageId, onCloseGame]);

  const buttons: PromptButtons | null = feedback ? promptButtons(session, feedback, me) : null;
  const hidden = feedback ? answered === feedback.messageId : true;
  const answer = (fn: () => void) => {
    if (!feedback) return;
    setAnswered(feedback.messageId);
    fn();
  };

  // the old left button played the "cancel" click (FeedbackPanel.btnLeftActionPerformed)
  const left = () =>
    answer(() => {
      sendBoolean(session.gameId, true);
      playSound('buttonCancel');
    });
  const right = () => {
    if (feedback?.mode === 'END') return onCloseGame();
    if (session.dialog?.kind === 'targetCards') useGames.getState().clearDialog(session.gameId);
    answer(() => sendBoolean(session.gameId, false));
  };
  const special = () => answer(() => sendString(session.gameId, 'special'));
  const undo = () => playerAction(session.gameId, 'UNDO');

  const serverSecond = feedback ? secondaryText(session, feedback, me?.name ?? null) : null;
  const second = serverSecond ?? promptInfo(session, buttons, me);

  // the obvious answer is gold; its alternative is quiet; two custom answers (Mulligan / Keep) stay equal
  const leftPrimary = !!buttons?.left && (!buttons.right || AFFIRMATIVE.has(buttons.left));
  const rightPrimary =
    !!buttons?.right &&
    (feedback?.mode === 'SELECT' ||
      feedback?.mode === 'END' ||
      (!buttons.left && buttons.right !== 'Cancel') ||
      (AFFIRMATIVE.has(buttons.right) && !leftPrimary));
  const confirm = buttons ? confirmSide(buttons) : null;
  const priorityPass = feedback?.mode === 'SELECT' && buttons?.right === 'Done';
  const stackSize = Object.keys(session.game?.stack ?? {}).length;

  // every button names its key: the confirm key (F2) for the affirmative, Enter to pass or close, Esc for
  // No/Cancel, else a letter that no configured hotkey uses
  const hotkeys = usePrefs((s) => s.hotkeys);
  const used = new Set<string>(
    Object.values(hotkeys ?? {}).flatMap((b) =>
      b && !b.mod && b.key.length === 1 ? [b.key.toLowerCase()] : [],
    ),
  );
  const keyFor = (label: string, side: 'left' | 'right'): { hint: string | null; key: string | null } => {
    if (side === 'right' && (priorityPass || feedback?.mode === 'END')) return { hint: 'Enter', key: null };
    if (confirm === side) return { hint: binding('confirm') ? hotkeyText('confirm') : null, key: null };
    if (NEGATIVE.has(label)) return { hint: 'Esc', key: 'Escape' };
    const letter = mnemonic(label, used);
    return { hint: letter?.toUpperCase() ?? null, key: letter };
  };
  const answers: Answer[] = [];
  if (buttons?.left)
    answers.push({
      side: 'left',
      label: buttons.left,
      icon: ANSWER_ICONS[buttons.left] ?? Check,
      primary: leftPrimary,
      ...keyFor(buttons.left, 'left'),
      onClick: left,
    });
  if (buttons?.right)
    answers.push({
      side: 'right',
      label: priorityPass
        ? stackSize
          ? 'Resolve'
          : 'Pass'
        : buttons.right === 'Close game'
          ? 'Close'
          : buttons.right,
      icon: priorityPass ? ChevronsRight : (ANSWER_ICONS[buttons.right] ?? X),
      primary: rightPrimary,
      ...keyFor(buttons.right, 'right'),
      onClick: right,
    });
  const specialLetter = buttons?.special ? mnemonic(buttons.special, used) : null;
  const specialAnswer: Answer | null = buttons?.special
    ? {
        side: 'left',
        label: buttons.special,
        icon: Zap,
        primary: false,
        hint: specialLetter?.toUpperCase() ?? null,
        key: specialLetter,
        onClick: special,
      }
    : null;

  // the keyboard reaches the answers shown (see promptControls)
  useEffect(() => {
    promptControls.confirm = () => {
      if (hidden || !buttons) return;
      const side = confirmSide(buttons);
      if (side === 'left') left();
      else if (side === 'right') right();
    };
    promptControls.pass = () => {
      if (hidden || !buttons || !buttons.right) return;
      if (feedback?.mode === 'SELECT' || feedback?.mode === 'END') right();
    };
    promptControls.undo = () => {
      if (buttons?.undo) undo();
    };
    promptControls.key = (e) => {
      if (hidden) return false;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      const hit = [...answers, ...(specialAnswer ? [specialAnswer] : [])].find((a) => a.key === k);
      if (!hit) return false;
      hit.onClick();
      return true;
    };
  });

  // out of the game (conceded, lost, left): nothing to pass any more, you only watch the rest
  const canPass = isPlayer && !!me && !me.hasLeft && feedback?.mode !== 'END';
  const passControl = canPass ? <PassModeControl gameId={session.gameId} me={me!} /> : null;
  const undoButton = buttons?.undo ? (
    <button type="button" className={UTILITY} onClick={undo}>
      <Undo2 className="size-4" />
      Undo
      <KeyHint keyName="Ctrl + Z" onGold={false} />
    </button>
  ) : null;
  // the default (gold) answer always comes last; which value each button sends is unchanged. Yes/No carry the
  // auto-answer menu
  const ordered = [...answers].sort((x, y) => Number(x.primary) - Number(y.primary));
  const replies = [
    ...(specialAnswer ? [<AnswerButton key="special" answer={specialAnswer} />] : []),
    ...ordered.map((a) => (
      <AutoAnswerMenu key={a.side} session={session} side={a.side} onClick={a.onClick}>
        <AnswerButton answer={a} />
      </AutoAnswerMenu>
    )),
  ];
  const utilities = passControl || undoButton;

  // the question at the left; at the right, one line: utilities | answers (the default last)
  return (
    <section
      aria-label="Prompt"
      className="relative flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line bg-bg-1/70 py-2 pr-3 pl-4"
    >
      <div
        aria-hidden
        className={clsx(
          'absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent to-transparent',
          TONE_LINE[tone],
        )}
      />
      <div className="flex min-w-[14rem] flex-1">
        <div className="min-w-0 flex-1" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={feedback?.messageId ?? 'none'}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4, transition: { duration: 0.1 } }}
              transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
            >
              <p className="text-[15px] leading-snug font-medium text-pretty text-fg">
                {feedback ? (
                  <RichText text={feedback.message} />
                ) : (
                  <span className="text-fg-muted">Waiting for the game…</span>
                )}
              </p>
              {second ? (
                <p className="mt-0.5 truncate text-xs text-fg-2">
                  <RichText text={second} />
                </p>
              ) : null}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {utilities ? (
          <>
            {passControl}
            {undoButton}
          </>
        ) : null}
        {utilities && (replies.length || canPass) ? (
          <span aria-hidden className="mx-1 h-5 w-px bg-line-strong" />
        ) : null}
        {replies.length ? (
          // just answered: the buttons stay, dimmed and locked (inert), until the game asks again
          <div
            inert={hidden}
            className={clsx(
              'flex items-center gap-2 transition-opacity duration-100',
              hidden && 'opacity-40 grayscale',
            )}
          >
            {replies}
          </div>
        ) : canPass ? (
          // nothing to answer (another player has priority, or the game is busy): the Pass button stays where it
          // always is, greyed out, so the answers never jump in and out of the banner
          <AnswerButton answer={IDLE_PASS} disabled />
        ) : null}
      </div>
    </section>
  );
}

/** the greyed-out Pass shown while there is nothing to answer */
const IDLE_PASS: Answer = {
  side: 'right',
  label: 'Pass',
  icon: ChevronsRight,
  primary: false,
  hint: 'Enter',
  key: null,
  onClick: () => {},
};

/** One answer: icon · label · key, all the same size. The primary one is gold; a disabled one is greyed out. */
function AnswerButton({ answer: a, disabled = false }: { answer: Answer; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={disabled ? undefined : a.onClick}
      className={clsx(
        ANSWER_SIZE,
        disabled
          ? 'cursor-default text-fg-muted shadow-[inset_0_0_0_1px_var(--color-line)]'
          : a.primary
            ? 'bg-accent text-bg-0 shadow-[0_1px_0_rgb(255_255_255/0.25)_inset,0_0_14px_-3px_rgb(226_179_86/0.5)] hover:bg-accent-hover'
            : 'text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)] hover:bg-white/6',
      )}
    >
      <a.icon className="size-4" />
      <span className="flex-1 truncate text-center">{a.label}</span>
      {a.hint ? <KeyHint keyName={a.hint} onGold={a.primary} /> : null}
    </button>
  );
}

/**
 * Game facts under prompts the server sent no second line for: whose turn and which step, what is being responded
 * to, the hand at a mulligan, the match score at the end. Read from the game state only; nothing here is sent.
 */
function promptInfo(
  session: GameSession,
  buttons: PromptButtons | null,
  me: PlayerView | null,
): string | null {
  const feedback = session.feedback;
  const game = session.game;
  if (!feedback || !game) return null;
  const mine = game.activePlayerName === me?.name;
  const where = [turnText(game, mine), game.step ? stepLabel(game.step) : null].filter(Boolean).join(' · ');
  const stack = stackTopFirst(game);
  const top = stack[0];
  const responding = top
    ? `Responding to ${top.name}${stack.length > 1 ? ` (+${stack.length - 1} more on the stack)` : ''}`
    : null;
  const players = game.players ?? [];

  if (buttons?.left === 'Mulligan' && buttons.right === 'Keep' && me)
    return `${me.handCount} cards in hand · ${me.libraryCount} in library`;
  if (feedback.mode === 'END' && players.length) {
    const score = players.map((p) => `${p.name} ${p.wins}`).join(' – ');
    return `Match ${score} · first to ${players[0]?.winsNeeded ?? 1} wins`;
  }
  if (feedback.mode === 'INFORM' && game.priorityPlayerName && game.priorityPlayerName !== me?.name)
    return `${where} · ${game.priorityPlayerName} has priority`;
  return [where, responding].filter(Boolean).join(' · ');
}

/** A tiny keycap naming the shortcut for a button; Enter is drawn as ↵. */
export function KeyHint({ keyName, onGold }: { keyName: string; onGold: boolean }) {
  return (
    <kbd
      aria-label={`Shortcut ${keyName}`}
      className={clsx(
        'inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-[5px] border border-b-2 px-1 font-sans text-[10px] leading-none font-semibold tracking-wide',
        onGold
          ? 'border-[#9c7226]/60 bg-[#f4d48d]/60 text-[#5a3f0c]'
          : 'border-white/15 border-b-white/25 bg-white/[0.06] text-fg-2',
      )}
    >
      {keyName === 'Enter' ? <CornerDownLeft className="size-3" strokeWidth={2.5} /> : keyName}
    </kbd>
  );
}

function LiveDot() {
  return (
    <span className="relative flex size-2">
      <span className="absolute inset-0 animate-ping rounded-full bg-info/60" />
      <span className="relative size-2 rounded-full bg-info" />
    </span>
  );
}

/** Yes/No carry an auto-answer menu on right-click (§5.3); other prompts render the button as is. */
function AutoAnswerMenu({
  session,
  side,
  onClick,
  children,
}: {
  session: GameSession;
  side: 'left' | 'right';
  onClick: () => void;
  children: ReactElement;
}) {
  if (session.feedback?.mode !== 'QUESTION') return children;
  const options = session.options ?? {};
  const originalId = typeof options.originalId === 'string' ? options.originalId : null;
  const autoText =
    typeof options.autoAnswerMessage === 'string'
      ? options.autoAnswerMessage
      : (session.feedback?.message ?? '');
  const yes = side === 'left';
  const word = yes ? 'YES' : 'NO';
  return (
    <ContextMenu trigger={children}>
      <ContextItem
        disabled={!originalId}
        onSelect={() => {
          playerAction(session.gameId, yes ? 'REQUEST_AUTO_ANSWER_ID_YES' : 'REQUEST_AUTO_ANSWER_ID_NO', {
            string: `${originalId}#${autoText}`,
          });
          onClick();
        }}
      >
        Always answer {word} for this text and ability
      </ContextItem>
      <ContextItem
        onSelect={() => {
          playerAction(session.gameId, yes ? 'REQUEST_AUTO_ANSWER_TEXT_YES' : 'REQUEST_AUTO_ANSWER_TEXT_NO', {
            string: autoText,
          });
          onClick();
        }}
      >
        Always answer {word} for this text
      </ContextItem>
      <ContextSeparator />
      <ContextItem onSelect={() => playerAction(session.gameId, 'REQUEST_AUTO_ANSWER_RESET_ALL')}>
        Reset all yes/no auto-answers
      </ContextItem>
    </ContextMenu>
  );
}

/** Pass modes behind one button, which names the running one; the menu also stops it (F3 does too). */
function PassModeControl({ gameId, me }: { gameId: string; me: PlayerView }) {
  const pending = useTable((s) => s.pendingSkip);
  const setPending = useTable((s) => s.setPendingSkip);
  usePrefs((s) => s.hotkeys); // the shortcuts shown follow Preferences
  const serverMode = activePassMode(me);
  const shown =
    (pending === 'cancel' ? null : pending ? PASS_MODES.find((m) => m.mode === pending) : serverMode) ?? null;
  const cancel = () => {
    setPending('cancel');
    playerAction(gameId, 'PASS_PRIORITY_CANCEL_ALL_ACTIONS');
  };

  return (
    <DropdownMenu
      side="top"
      align="start"
      trigger={
        <button
          type="button"
          className={clsx(
            UTILITY,
            shown &&
              'bg-info/15 text-info shadow-[inset_0_0_0_1px_rgb(90_168_240/0.45)] hover:bg-info/25 hover:text-info',
          )}
        >
          {shown ? <LiveDot /> : <FastForward className="size-4" />}
          {shown ? shown.short : 'Pass to'}
          <ChevronDown className="size-3.5 opacity-60" />
        </button>
      }
    >
      {shown ? (
        <>
          <DropdownItem shortcut={hotkeyText('cancelSkip')} icon={<CircleSlash />} onSelect={cancel}>
            Stop passing ({shown.short})
          </DropdownItem>
          <DropdownSeparator />
        </>
      ) : null}
      {PASS_MODES.map((mode) => (
        <DropdownItem
          key={mode.mode}
          shortcut={hotkeyText(mode.hotkey)}
          onSelect={() => {
            setPending(mode.mode);
            playerAction(gameId, mode.action);
          }}
        >
          {mode.label}
        </DropdownItem>
      ))}
      <DropdownItem onSelect={() => playerAction(gameId, 'PASS_PRIORITY_UNTIL_NEXT_TURN_SKIP_STACK')}>
        Pass everything until next turn (skip stack)
      </DropdownItem>
      {shown ? null : (
        <>
          <DropdownSeparator />
          <DropdownItem shortcut="F3" onSelect={cancel}>
            Cancel active pass
          </DropdownItem>
        </>
      )}
    </DropdownMenu>
  );
}
