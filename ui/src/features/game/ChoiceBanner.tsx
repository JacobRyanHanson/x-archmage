/**
 * The server's choices (§2.7–§2.11), asked in the prompt banner where the eye already is instead of in popups over
 * the board: the question at the left, its options and answers in the same line at the right (a long list as one
 * dropdown you type into). Cards to choose from (library searches, piles, trigger order) show in the side panel's
 * own tab for the choice (ChoiceCards), so the hand and the table stay put. What each answer sends is the old
 * client's.
 */
import * as RadixPopover from '@radix-ui/react-popover';
import clsx from 'clsx';
import { Check, ChevronDown, Minus, Plus, Square, X, type LucideIcon } from 'lucide-react';
import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AbilityView, ChoiceHintType, GameView, PlayerView } from '@/bridge/types';
import { CardLink } from '@/components/mtg/CardLink';
import { CardLinksAbove } from '@/components/mtg/cardLinks';
import { COLORLESS, MANA_BY_LETTER, MANA_COLORS } from '@/components/mtg/manaColors';
import { plainText } from '@/components/mtg/markup';
import { ManaSymbol, RichText } from '@/components/mtg/RichText';
import { TypeIcon } from '@/components/mtg/TypeIcon';
import { CARD_TYPE_ICONS } from '@/components/mtg/cardTypeIconPaths';
import { LAND_TYPE_ICONS, type TypeIconPaths } from '@/components/mtg/typeIconPaths';
import { hoverUnderline } from '@/components/ui/classes';
import { isTypingTarget } from '@/components/ui/dom';
import { sentenceCase } from '@/lib/text';
import { KeyHint } from '@/components/ui/KeyHint';
import { ContextItem, ContextMenu, ContextSeparator } from '@/components/ui/menu';
import { Select, Tooltip, WhyDisabled } from '@/components/ui/primitives';
import { useGames, type GameDialog, type GameSession } from '@/state/games';
import { sendBoolean, sendInteger, sendString, sendUUID } from './actions';
import { useDialogEscape } from './layers';
import { splitMessage, plainNames } from './dialogText';
import {
  cardModes,
  chosenModes,
  modeSource,
  MODES,
  notePick,
  parseOption,
  placeModes,
  unavailableReason,
  useModePicks,
} from './modePicks';
import { CHOOSE_OPTION_CANCEL_ID, CHOOSE_OPTION_DONE_ID } from './model';
import { isServerRemember, keepOrder, promptKey, rememberServer, useRemember } from './remember';

const JAVA_MAX_INT = 2147483647;
/** more options than this, or a server that asks for it, and the options are one dropdown to type into */
const SEARCH_FROM = 12;

const MANA_CHOICE: Record<string, string> = Object.fromEntries(
  [...MANA_COLORS, COLORLESS].map((c) => [c.name, c.letter]),
);

/* ------------------------------------------------------------ the shell */

export interface BannerAction {
  label: string;
  icon?: LucideIcon;
  /** option: an answer that is one of the choices (a pile), looking like the options' pills */
  tone?: 'primary' | 'quiet' | 'danger' | 'option';
  hint?: string | null;
  disabled?: boolean;
  /** while `disabled`: why, shown on its hover */
  reason?: string;
  onClick: () => void;
}

/** One answer, the prompt banner's size and look: the default gold, a destructive one red, the rest quiet. */
export function BannerButton({ action: a }: { action: BannerAction }) {
  const Icon = a.icon;
  const tone = a.tone ?? 'quiet';
  return (
    <WhyDisabled reason={a.reason}>
      <button
        type="button"
        disabled={a.disabled}
        onClick={a.onClick}
        className={clsx(
          'flex h-8 min-w-28 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold transition-colors disabled:cursor-default disabled:opacity-40',
          tone === 'primary'
            ? 'bg-accent text-bg-0 shadow-[0_1px_0_rgb(255_255_255/0.25)_inset,0_0_14px_-3px_rgb(226_179_86/0.5)] enabled:hover:bg-accent-hover'
            : tone === 'danger'
              ? 'bg-danger/15 text-danger shadow-[inset_0_0_0_1px_rgb(242_109_109/0.45)] enabled:hover:bg-danger/25'
              : tone === 'option'
                ? 'bg-bg-3/70 text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)] enabled:hover:bg-bg-4 enabled:hover:shadow-[inset_0_0_0_1px_rgb(226_179_86/0.7)]'
                : 'text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)] enabled:hover:bg-white/6',
        )}
      >
        {Icon ? <Icon className="size-4" /> : null}
        <span className="flex-1 truncate text-center">{a.label}</span>
        {a.hint ? <KeyHint keyName={a.hint} onGold={tone === 'primary'} /> : null}
      </button>
    </WhyDisabled>
  );
}

/**
 * The banner: question and its second line at the left; the options, then the answers (the default last) at the
 * right. A gold line across the top says the game is waiting on you.
 */
export function BannerShell({
  gameId,
  title,
  sub,
  actions,
  aside,
}: {
  /** the game asking: the "Remember" switch shows for a prompt that can be answered the same way again */
  gameId?: string;
  title: ReactNode;
  sub?: ReactNode;
  actions: BannerAction[];
  /** before the answers: the options, a running total */
  aside?: ReactNode;
}) {
  const question = useRef<HTMLDivElement>(null);
  const shown = useContext(BannerSession);
  const stored = useGames((s) => (gameId ? s.games[gameId] : undefined));
  const session = shown ?? stored;
  // Remember goes first among the answers, as on the prompt bar
  const remember =
    gameId && session && promptKey(session) ? <RememberSwitch gameId={gameId} session={session} /> : null;
  return (
    // a card named in the banner shows above its name, as over a hand card: the banner is at the screen's foot
    <CardLinksAbove.Provider value>
      <section
        aria-label="Prompt"
        className="relative flex min-h-14 items-center gap-4 border-t border-line bg-bg-1/70 py-2 pr-3 pl-4"
      >
        <div
          aria-hidden
          className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent to-transparent"
        />
        {/* a card named in the question shows above the whole question */}
        <CardLinksAbove.Provider value={question}>
          <div ref={question} className="max-w-[40%] min-w-[14rem] shrink-0" aria-live="polite">
            <p className="text-[15px] leading-snug font-medium text-pretty text-fg">{title}</p>
            {sub ? <p className="mt-0.5 truncate text-xs text-fg-2">{sub}</p> : null}
          </div>
        </CardLinksAbove.Provider>
        {/* the options take what room is left, on one line (Options): the banner keeps the prompt's height */}
        <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
          {aside}
          {aside && (remember || actions.length) ? (
            <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line-strong" />
          ) : null}
          {remember}
          {actions.map((a) => (
            <BannerButton key={a.label} action={a} />
          ))}
        </div>
      </section>
    </CardLinksAbove.Provider>
  );
}

/** keys while a banner choice is up: digits, Enter, Esc, Backspace (a text field keeps its own) */
function useBannerKeys(onKey: (e: KeyboardEvent) => boolean) {
  const latest = useRef(onKey);
  useEffect(() => {
    latest.current = onKey;
  });
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (latest.current(e)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener('keydown', listener, true);
    return () => window.removeEventListener('keydown', listener, true);
  }, []);
}

/**
 * An option in the banner's line: answer-sized, its key last, its text cut short when room is tight. Hovering shows
 * all of it (or `tip`, a hint the server gives; none where a card preview shows instead).
 */
function Pill({
  number,
  label,
  icon,
  times,
  selected,
  tip,
  tipTitle,
  linked,
  unavailable,
  onClick,
}: {
  number?: number | null;
  label: string;
  icon?: ReactNode;
  /** a mode that may be chosen again: how often it is chosen so far */
  times?: number;
  /** chosen already: ticked, gold */
  selected?: boolean;
  /** the hover's text: the label by default (its whole text where the pill cuts it short), none when null (a card shows instead) */
  tip?: ReactNode | null;
  /** the hover's title over its text, as a rules term's hint (Power / Toughness) */
  tipTitle?: ReactNode;
  /** a card shows on hover (a CardLink around it): the label underlined as rules terms are */
  linked?: boolean;
  /** can't be chosen now (a mode with no legal target): shown dimmed, so every option can still be seen */
  unavailable?: boolean;
  /** none for a chosen mode the server no longer offers, or one it doesn't offer */
  onClick: (() => void) | null;
}) {
  const button = (
    <button
      type="button"
      // not `disabled`: a chosen mode still shows its text on hover
      aria-disabled={!onClick || undefined}
      onClick={onClick ?? undefined}
      aria-pressed={selected}
      className={clsx(
        'flex h-8 max-w-full min-w-0 items-center gap-1.5 rounded-lg px-2 text-[12.5px] font-medium transition-colors',
        unavailable
          ? 'cursor-default bg-bg-3/40 text-fg-muted opacity-50 shadow-[inset_0_0_0_1px_var(--color-line)]'
          : selected
            ? clsx(
                'bg-accent/15 text-accent shadow-[inset_0_0_0_1px_rgb(226_179_86/0.6)]',
                onClick ? 'hover:bg-accent/25' : 'cursor-default',
              )
            : 'bg-bg-3/70 text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)] hover:bg-bg-4 hover:shadow-[inset_0_0_0_1px_rgb(226_179_86/0.7)]',
      )}
    >
      {selected ? <Check className="size-3.5 shrink-0" /> : null}
      {icon}
      <span className={clsx('min-w-0 truncate', linked && hoverUnderline)}>
        <RichText text={label} />
      </span>
      {times ? (
        <span className="tabular -ml-1 shrink-0 text-[12px] font-semibold text-accent">×{times}</span>
      ) : null}
      {number != null && number <= 9 ? (
        <KeyHint keyName={String(number)} onGold={selected ? 'tint' : false} />
      ) : null}
    </button>
  );
  if (tip === null) return button;
  const text = tip === undefined ? <RichText text={label} /> : tip;
  return (
    <Tooltip title={tipTitle} content={text}>
      {button}
    </Tooltip>
  );
}

/**
 * "Remember": the answer given next is given for you whenever the game asks this again (remember.ts); at a card-order
 * prompt, "Keep this order" puts the cards back as shown, now and every time. Shown only where an answer can be
 * reused, first among the answers and looking like them (as Cancel; gold while on). `size` is the bar's own answer
 * size.
 */
export function RememberSwitch({
  gameId,
  session: given,
  size = 'min-w-28 px-2.5',
}: {
  gameId: string;
  session?: GameSession;
  size?: string;
}) {
  const stored = useGames((s) => (given ? undefined : s.games[gameId]));
  const session = given ?? stored;
  const armed = useRemember((s) => s.armed[gameId] ?? null);
  const k = session ? promptKey(session) : null;
  if (!k) return null;
  const order = k.kind === 'order';
  const on = !order && armed === k.key;
  const label = order ? 'Keep this order' : 'Remember';
  return (
    <Tooltip
      title={order ? 'Keep this order' : 'Remember this answer'}
      content={
        order
          ? 'Puts the cards back in the order shown, now and whenever this asks again this game.'
          : `Your next answer is given for you whenever ${k.about ? `${k.about} asks` : 'the game asks'} this again this game. The game menu's Remembered answers lists them, to forget one.`
      }
    >
      <button
        type="button"
        aria-pressed={on}
        onClick={() => (order ? keepOrder(gameId) : useRemember.getState().arm(gameId, on ? null : k.key))}
        className={clsx(
          'flex h-8 shrink-0 items-center gap-1.5 rounded-lg text-[13px] font-semibold transition-colors',
          size,
          on
            ? 'bg-accent/15 text-accent shadow-[inset_0_0_0_1px_rgb(226_179_86/0.6)] hover:bg-accent/25'
            : 'text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)] hover:bg-white/6',
        )}
      >
        {on ? <Check className="size-4" /> : <Square className="size-4 text-fg-2" />}
        <span className="flex-1 truncate text-center">{label}</span>
      </button>
    </Tooltip>
  );
}

/** what a list choice asks for, from its question: "Choose a creature type" → "Creature type" */
function choiceKind(message: string): string | null {
  const m = /^choose (?:a |an |the |one )?(.+?)(?: to .*| for .*)?$/i.exec(plainText(message).trim());
  return m ? sentenceCase(m[1]!) : null;
}

/** "Cast Stomp: Damage can't be…" reads "Cast Stomp" in the banner's line; the rest is on hover */
function shortLabel(text: string): string {
  const cast = /^((?:Cast|Play) [^:]+):/.exec(text);
  return cast ? cast[1]! : text;
}

/* ------------------------------------------------------------ the choices */

/** the session a choice banner shows (the game's own, or a preview's that is not in the store) */
const BannerSession = createContext<GameSession | null>(null);

export function ChoiceBanner({ session }: { session: GameSession }) {
  return (
    <BannerSession.Provider value={session}>
      <ChoiceBannerBody session={session} />
    </BannerSession.Provider>
  );
}

function ChoiceBannerBody({ session }: { session: GameSession }) {
  const dialog = session.dialog;
  if (!dialog) return null;
  const close = () => useGames.getState().clearDialog(session.gameId);
  switch (dialog.kind) {
    case 'ability':
      return (
        <AbilityBanner
          key={dialog.messageId}
          dialog={dialog}
          gameId={session.gameId}
          game={session.game}
          close={close}
        />
      );
    case 'choice':
      return <ListBanner key={dialog.messageId} dialog={dialog} gameId={session.gameId} close={close} />;
    case 'amount':
      return <AmountBanner key={dialog.messageId} dialog={dialog} gameId={session.gameId} close={close} />;
    case 'multiAmount':
      return (
        <SplitBanner
          key={dialog.messageId}
          dialog={dialog}
          game={session.game}
          gameId={session.gameId}
          close={close}
        />
      );
    case 'pile':
      return <PileBanner key={dialog.messageId} dialog={dialog} gameId={session.gameId} close={close} />;
    case 'targetCards':
      return null; // the prompt banner's own Done / Cancel, with the cards in the side panel (ChoiceCards)
  }
}

/** §2.7: an option per ability, numbered as the server numbers them; Done and Cancel as answers, Cancel sending false when the server gave none */
function AbilityBanner({
  dialog,
  gameId,
  game,
  close,
}: {
  dialog: Extract<GameDialog, { kind: 'ability' }>;
  gameId: string;
  game: GameView | null;
  close: () => void;
}) {
  const [title, about] = splitMessage(dialog.message || 'Choose spell or ability to play');
  const modes = MODES.exec(title);
  const picked = useModePicks((s) => s.picks);
  // the card's own list of modes, for the ones the server leaves out because they can't be chosen now
  const source = modes ? modeSource(game, dialog.message ?? '') : null;
  const cardList = cardModes(source);
  // the modes already chosen for this spell: the server leaves them out of the list; we remember our own clicks
  const chosen = modes ? chosenModes(picked, Number(modes[1]), about) : [];
  const pick = (id: string | null) => {
    if (id) sendUUID(gameId, id);
    else sendBoolean(gameId, false);
    if (modes) {
      const option = id ? numbered.find((o) => o.id === id) : undefined;
      notePick(Number(modes[1]), about, option ? { number: option.number, text: option.text } : null);
    }
    close();
  };
  const options = dialog.choices.filter(
    ([id]) => id !== CHOOSE_OPTION_DONE_ID && id !== CHOOSE_OPTION_CANCEL_ID,
  );
  const done = dialog.choices.some(([id]) => id === CHOOSE_OPTION_DONE_ID);
  const cancelId = dialog.choices.some(([id]) => id === CHOOSE_OPTION_CANCEL_ID)
    ? CHOOSE_OPTION_CANCEL_ID
    : null;
  const numbered = options.map(([id, text]) => ({ id, ...parseOption(text) }));

  useBannerKeys((e) => {
    if (isTypingTarget(e.target)) return false;
    if (/^[1-9]$/.test(e.key)) {
      const hit = numbered.find((o) => o.number === Number(e.key));
      if (hit) pick(hit.id);
      return !!hit;
    }
    if ((e.key === ' ' || e.key === 'Enter') && done) return (pick(CHOOSE_OPTION_DONE_ID), true);
    if (e.key === 'Backspace') {
      // the old client: Backspace without the server's Cancel sends false and leaves the picker up
      if (cancelId) pick(cancelId);
      else sendBoolean(gameId, false);
      return true;
    }
    return false;
  });
  // Esc as the Cancel answer, once nothing above the banner (a menu, a pinned card) takes it first (layers.ts)
  useDialogEscape(() => pick(cancelId));

  // the hover: what kind of answer it is over the option's whole text
  const tipTitle = modes ? 'Mode' : 'Ability';
  const items = numbered.map((o) => ({ ...o, text: sentenceCase(o.text) }));
  // "Cast Stomp" for "Cast Stomp: Damage can't…", unless that would read the same as another option
  const shorts = items.map((o) => shortLabel(o.text));
  const label = (i: number) =>
    shorts.filter((x) => x === shorts[i]).length > 1 ? items[i]!.text : shorts[i]!;
  // a chosen mode back in its place in the list, ticked (the server no longer offers it)
  const gone = chosen.filter(
    (c, i) =>
      !items.some((o) => o.number === c.number) && chosen.findIndex((d) => d.number === c.number) === i,
  );
  const listed = [
    ...items.map((o, i) => ({
      key: o.id,
      number: o.number,
      label: label(i),
      text: o.text,
      times: o.times,
      unavailable: false,
      why: null as string | null,
      onClick: () => pick(o.id),
    })),
    ...gone.map((c) => ({
      key: `chosen-${c.number}`,
      number: c.number,
      label: c.text,
      text: c.text,
      times: undefined,
      unavailable: false,
      why: null as string | null,
      onClick: null,
    })),
  ];
  // in the card's order with its other modes dimmed between them, when the card's text lists them; else by number
  const placed = modes
    ? placeModes(
        cardList,
        listed.map((e) => e.text),
      )
    : null;
  // the server numbers modes by their place on the card, so a mode left out still has its number
  const cardNumbered =
    !!placed && listed.every((e, i) => e.number == null || e.number === placed.order[i]! + 1);
  const entries = placed
    ? [
        ...listed.map((e, i) => ({ ...e, at: placed.order[i]! })),
        ...placed.others.map(({ index, text }) => ({
          key: `unavailable-${index}`,
          // its number on the card, as the server numbers the others (its key, dimmed with it; it picks nothing)
          number: cardNumbered ? index + 1 : null,
          label: sentenceCase(plainText(text)),
          text: sentenceCase(plainText(text)),
          times: undefined,
          unavailable: true,
          why: unavailableReason(text, source?.rules ?? []),
          onClick: null,
          at: index,
        })),
      ].sort((a, b) => a.at - b.at)
    : listed.sort((a, b) => (a.number ?? 99) - (b.number ?? 99));
  // Done before enough modes are chosen (the server offers it only once they are): there, greyed out
  const max = modes ? Number(modes[2]) : 0;
  const least = modes?.[3] ? Number(modes[3]) : 1;
  return (
    <BannerShell
      gameId={gameId}
      title={<RichText text={title} />}
      sub={about ? <RichText text={about} /> : 'Click one, or press its number'}
      aside={
        <Options
          items={entries.map((e) => (
            <Pill
              key={e.key}
              number={e.number}
              label={e.label}
              times={e.times}
              selected={(!e.onClick && !e.unavailable) || !!e.times}
              unavailable={e.unavailable}
              tip={
                e.unavailable ? (
                  <>
                    <RichText text={e.text} />
                    <span className="mt-1 block text-fg-muted">{e.why}</span>
                  </>
                ) : undefined
              }
              tipTitle={tipTitle}
              onClick={e.onClick}
            />
          ))}
          // no narrower than a few words each (three "Llanowar …" tell nothing apart); too many for that, every one in
          // a list with its whole text (the number keys still pick without it)
          least={ABILITY_MIN}
          crowded={
            <CrowdedPanel label={`Show all ${entries.length}`} className="w-96 p-1.5">
              <div className="flex min-h-0 flex-col overflow-y-auto">
                {entries.map((e) => (
                  <button
                    key={e.key}
                    type="button"
                    aria-disabled={!e.onClick || undefined}
                    onClick={e.onClick ?? undefined}
                    className={clsx(
                      'flex items-start gap-2.5 rounded-md px-2 py-1.5 text-left text-[12.5px] leading-snug transition-colors',
                      e.unavailable
                        ? 'cursor-default text-fg-muted opacity-50'
                        : e.onClick
                          ? 'text-fg hover:bg-white/6'
                          : 'cursor-default text-accent',
                    )}
                  >
                    {e.number != null && e.number <= 9 ? (
                      <KeyHint keyName={String(e.number)} onGold={e.onClick ? false : 'tint'} />
                    ) : (
                      <span className="w-[18px] shrink-0" />
                    )}
                    <span className="min-w-0 flex-1">
                      <RichText text={e.text} />
                      {e.why ? <span className="block text-[11.5px] text-fg-muted">{e.why}</span> : null}
                    </span>
                    {!e.onClick && !e.unavailable ? <Check className="mt-0.5 size-3.5 shrink-0" /> : null}
                    {e.times ? (
                      <span className="tabular shrink-0 text-[12px] font-semibold text-accent">
                        ×{e.times}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            </CrowdedPanel>
          }
        />
      }
      actions={[
        { label: 'Cancel', icon: X, hint: 'Esc', onClick: () => pick(cancelId) },
        ...(done || max > 1
          ? [
              {
                label: 'Done',
                icon: Check,
                tone: 'primary' as const,
                hint: done ? 'Space' : null,
                disabled: !done,
                reason: least > 1 ? `Choose at least ${least} modes first` : 'Choose a mode first',
                onClick: () => pick(CHOOSE_OPTION_DONE_ID),
              },
            ]
          : []),
      ]}
    />
  );
}

/** a button in the bar opening the options that don't fit there, in the tooltips' panel above it */
function CrowdedPanel({
  label,
  className,
  children,
}: {
  label: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <RadixPopover.Root>
      <RadixPopover.Trigger asChild>
        <button
          type="button"
          className="flex h-8 shrink-0 items-center gap-2 rounded-lg bg-bg-3/70 px-2.5 text-[12.5px] font-medium text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)] hover:bg-bg-4 data-[state=open]:shadow-[inset_0_0_0_1px_var(--color-accent)]"
        >
          {label}
          <ChevronDown className="size-4 text-fg-muted" />
        </button>
      </RadixPopover.Trigger>
      <RadixPopover.Portal>
        <RadixPopover.Content
          side="top"
          align="end"
          sideOffset={8}
          // opened by the mouse: no first row ringed as if picked (Esc still closes it)
          onOpenAutoFocus={(e) => e.preventDefault()}
          className={clsx(
            'z-50 flex max-h-[var(--radix-popover-content-available-height)] animate-fade-in flex-col rounded-lg bg-bg-1 text-fg shadow-[inset_0_0_0_1px_var(--color-line),0_12px_32px_rgb(0_0_0/0.55)]',
            className,
          )}
        >
          {children}
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

/** the drawings of a kind of type, loaded the first time a choice asks for one */
const TYPE_ICON_SETS = {
  creature: () => import('@/components/mtg/creatureTypeIconPaths').then((m) => m.CREATURE_TYPE_ICONS),
  planeswalker: () =>
    import('@/components/mtg/planeswalkerTypeIconPaths').then((m) => m.PLANESWALKER_TYPE_ICONS),
  // the nine card types are always loaded (the deck editor's type filters show them)
  card: () => Promise.resolve(CARD_TYPE_ICONS),
};

/** an ability or mode shrinks no further than this, its label a few words long, before they go into a list */
const ABILITY_MIN = 170;

/** an option may shrink to this (its text cut short, all of it on hover) before the options no longer fit */
const OPTION_MIN = 112;

/**
 * The options beside the answers, on one line in the room the question and answers leave. When they don't all fit
 * at their own width, as many as can be stay whole: the longest is cut short first (all of it on hover), as far as
 * it must, then the next; when even `least` each doesn't fit, `crowded` (one dropdown) instead, so the banner never
 * grows. Without `crowded` they wrap. An invisible copy measures each at its own width.
 */
function Options({
  items,
  crowded,
  least = OPTION_MIN,
}: {
  items: ReactNode[];
  crowded?: ReactNode;
  least?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  // each option's widest (none: its own width), or false when they can't fit at all
  const [caps, setCaps] = useState<(number | undefined)[] | false>([]);
  useLayoutEffect(() => {
    const el = box.current;
    const copy = probe.current;
    if (!el || !copy) return;
    const measure = () => {
      // a fair share each: what fits whole stays whole, the longer ones are all cut to the same width (no narrower
      // than `least`, or they go into the dropdown)
      const widths = [...copy.children].map((c) => c.getBoundingClientRect().width);
      let room = el.clientWidth - 8 * Math.max(0, widths.length - 1) - 1;
      if (widths.reduce((a, b) => a + b, 0) <= room) return setCaps(widths.map(() => undefined));
      const order = widths.map((_, i) => i).sort((a, b) => widths[a]! - widths[b]!);
      let cap = 0;
      for (const [k, i] of order.entries()) {
        const share = room / (order.length - k);
        if (widths[i]! > share) {
          cap = Math.floor(share);
          break;
        }
        room -= widths[i]!;
      }
      setCaps(cap < least ? false : widths.map((w) => (w > cap ? cap : undefined)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    observer.observe(copy);
    return () => observer.disconnect();
  }, [items.length, least]);
  return (
    <div ref={box} className="relative flex min-w-0 flex-1 items-center justify-end gap-2">
      <div
        ref={probe}
        aria-hidden
        className="pointer-events-none invisible absolute right-0 flex w-max gap-2"
      >
        {items.map((item, i) => (
          <span key={i} className="flex shrink-0">
            {item}
          </span>
        ))}
      </div>
      {caps !== false || !crowded ? (
        <div className={clsx('flex min-w-0 justify-end gap-2', caps === false && 'flex-wrap')}>
          {items.map((item, i) => (
            // an option with its card on hover sits in the hover's own wrapper: that shrinks too, to the cap
            <span
              key={i}
              className="flex min-w-0 shrink-0 [&>*]:min-w-0"
              style={{ maxWidth: caps ? caps[i] : undefined }}
            >
              {item}
            </span>
          ))}
        </div>
      ) : (
        crowded
      )}
    </div>
  );
}

/**
 * §2.8, one click to answer: the options beside the answers, or one dropdown to type into when the list is long; the
 * special switch by them. Sends the key, "#"-prefixed when the switch is on; with the switch on, a choice that may
 * be empty (specialCanBeEmpty) also takes OK with nothing chosen, sending nothing as the old dialog did.
 */
function ListBanner({
  dialog,
  gameId,
  close,
}: {
  dialog: Extract<GameDialog, { kind: 'choice' }>;
  gameId: string;
  close: () => void;
}) {
  const choice = dialog.choice;
  const keyed = Object.keys(choice.keyChoices ?? {}).length > 0;
  const base: { key: string; value: string }[] = keyed
    ? (choice.keyChoicesOrder?.length ? choice.keyChoicesOrder : Object.keys(choice.keyChoices)).map(
        (key) => ({
          key,
          value: choice.keyChoices[key] ?? key,
        }),
      )
    : (choice.choices ?? []).map((value) => ({ key: value, value }));
  const sortData = choice.sortData ?? {};
  if (Object.keys(sortData).length)
    base.sort((a, b) => (sortData[a.key] ?? 0) - (sortData[b.key] ?? 0) || a.value.localeCompare(b.value));
  const searchable = choice.searchEnabled || base.length > SEARCH_FROM;
  const [special, setSpecial] = useState(false);

  const submit = (key: string) => {
    sendString(gameId, `${special ? '#' : ''}${key}`);
    close();
  };
  const chooseNothing = () => {
    sendString(gameId, null);
    close();
  };
  const cancel = () => {
    if (!choice.required) chooseNothing();
  };
  useDialogEscape(cancel);
  useBannerKeys((e) => {
    if (isTypingTarget(e.target)) return false;
    if (!searchable && /^[1-9]$/.test(e.key)) {
      const row = base[Number(e.key) - 1];
      if (row) submit(row.key);
      return !!row;
    }
    return false;
  });

  const [title, about] = splitMessage(choice.message || 'Make a choice');
  const sub = choice.subMessage || about;
  // a colour of mana shows its mana symbol; a basic land type its landscape; a creature, card or planeswalker type its
  // drawing (each set loads the first time one is asked for)
  const message = choice.message ?? '';
  const iconSet = /(creature|planeswalker|card) type/i.exec(message)?.[1]?.toLowerCase() as
    keyof typeof TYPE_ICON_SETS | undefined;
  const [loaded, setLoaded] = useState<{ set: string; icons: Record<string, TypeIconPaths> } | null>(null);
  useEffect(() => {
    if (iconSet) void TYPE_ICON_SETS[iconSet]().then((icons) => setLoaded({ set: iconSet, icons }));
  }, [iconSet]);
  const typeIcons = /land type/i.test(message)
    ? LAND_TYPE_ICONS
    : loaded && loaded.set === iconSet
      ? loaded.icons
      : null;
  const iconOf = (row: { value: string }): ReactNode => {
    const mana = choice.manaColorChoice ? MANA_CHOICE[row.value] : undefined;
    if (mana) return <ManaSymbol symbol={mana} size="sm" />;
    const paths = typeIcons?.[plainText(row.value)];
    return paths ? <TypeIcon paths={paths} className="text-fg-2" /> : undefined;
  };
  /**
   * An option's hover (PickChoiceDialog.choiceHintShow): the choice's hint type with the option's value as the hint,
   * unless the option has its own [type, hint]. Cards, dungeons and game objects show as the card; text in the tooltip,
   * under what the choice asks for ("Creature type").
   */
  const kind = choiceKind(choice.message ?? '') ?? undefined;
  const listTip = (value: string, hint: string) => ({
    tipTitle: kind,
    tip: <RichText text={hint && hint !== value ? `${value} (${hint})` : value} />,
  });
  const option = (row: { key: string; value: string }, i: number) => {
    const own = choice.hintData?.[row.key];
    const type = (own?.[0] ?? choice.hintType) as ChoiceHintType;
    const hint = own?.[1] ?? row.value;
    const card = !!hint && (type === 'CARD' || type === 'CARD_DUNGEON' || type === 'GAME_OBJECT');
    const pill = (
      <Pill
        number={i + 1}
        label={plainText(row.value)}
        icon={iconOf(row)}
        {...(card ? { tip: null, linked: true } : listTip(row.value, hint))}
        onClick={() => submit(row.key)}
      />
    );
    if (!card)
      return (
        <span key={row.key} className="contents">
          {pill}
        </span>
      );
    return type === 'GAME_OBJECT' ? (
      <CardLink key={row.key} objectId={hint} above>
        {pill}
      </CardLink>
    ) : (
      <CardLink key={row.key} name={hint} kind={type} above>
        {pill}
      </CardLink>
    );
  };
  // a switch that reads and lights up like the options beside it
  // the server's own "Remember answer" (replacement effect order) gives way to the Remember switch, which lists it
  const specialSwitch =
    choice.specialEnabled && !isServerRemember(choice) ? (
      <Pill
        label={choice.specialText ?? ''}
        icon={special ? undefined : <Square className="size-3.5 shrink-0 text-fg-2" />}
        selected={special}
        tipTitle={choice.specialText ?? undefined}
        tip={choice.specialHint ? <RichText text={choice.specialHint} /> : ''}
        onClick={() => setSpecial((on) => !on)}
      />
    ) : null;

  const dropdown = (
    <Select
      value={undefined}
      onChange={submit}
      options={base.map((r) => {
        const icon = iconOf(r);
        const text = plainText(r.value);
        return {
          value: r.key,
          label: icon ? (
            <span className="flex items-center gap-2">
              {icon}
              {text}
            </span>
          ) : (
            text
          ),
          search: text,
        };
      })}
      placeholder={`${plainText(title)}…`}
      ariaLabel={plainText(title)}
      className={`${BANNER_FIELD} w-64`}
      side="top"
    />
  );
  const options = searchable ? dropdown : <Options items={base.map(option)} crowded={dropdown} />;

  return (
    <BannerShell
      gameId={gameId}
      title={<RichText text={title} />}
      sub={sub ? <RichText text={sub} /> : searchable ? 'Type to find one' : 'Click one, or press its number'}
      aside={
        <>
          {options}
          {specialSwitch}
        </>
      }
      actions={[
        ...(choice.required ? [] : [{ label: 'Cancel', icon: X, hint: 'Esc', onClick: cancel }]),
        ...(special && choice.specialCanBeEmpty
          ? [{ label: 'OK', icon: Check, tone: 'primary' as const, onClick: chooseNothing }]
          : []),
      ]}
    />
  );
}

/** a dropdown in the banner looks like the options beside it: their fill, their corners */
const BANNER_FIELD = 'h-8 shrink-0 rounded-lg bg-bg-3/70';

/** a number between bounds: − value + */
function Stepper({
  value,
  min,
  max,
  onChange,
  onEnter,
  autoFocus,
  bare,
}: {
  value: number;
  min: number;
  max: number | null;
  onChange: (v: number) => void;
  onEnter?: () => void;
  autoFocus?: boolean;
  /** no outline of its own: an item's outline holds it with its name */
  bare?: boolean;
}) {
  const clamp = (v: number) => Math.max(min, max == null ? v : Math.min(max, v));
  const step =
    'flex size-7 items-center justify-center rounded-md text-fg-2 transition-colors enabled:hover:bg-white/8 enabled:hover:text-fg disabled:opacity-30';
  return (
    // the options' fill and outline (Announce X); a split item's outline holds it beside its name
    <span
      className={clsx(
        'flex shrink-0 items-center',
        !bare && 'h-9 rounded-lg bg-bg-3/70 px-0.5 shadow-[inset_0_0_0_1px_var(--color-line-strong)]',
      )}
    >
      <WhyDisabled reason={`Can't go below ${min}`}>
        <button
          type="button"
          className={step}
          disabled={value <= min}
          onClick={() => onChange(clamp(value - 1))}
          aria-label="Less"
        >
          <Minus className="size-3.5" />
        </button>
      </WhyDisabled>
      <input
        type="number"
        value={value}
        autoFocus={autoFocus}
        onChange={(e) =>
          onChange(Number.isFinite(e.target.valueAsNumber) ? Math.trunc(e.target.valueAsNumber) : min)
        }
        onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
        className="tabular w-10 bg-transparent text-center text-sm font-semibold text-fg outline-none [&::-webkit-inner-spin-button]:appearance-none"
      />
      <WhyDisabled reason={`Can't go above ${max}`}>
        <button
          type="button"
          className={step}
          disabled={max != null && value >= max}
          onClick={() => onChange(clamp(value + 1))}
          aria-label="More"
        >
          <Plus className="size-3.5" />
        </button>
      </WhyDisabled>
    </span>
  );
}

/** §2.10: the number by the answer, starting at the least; no cancel */
function AmountBanner({
  dialog,
  gameId,
  close,
}: {
  dialog: Extract<GameDialog, { kind: 'amount' }>;
  gameId: string;
  close: () => void;
}) {
  const [value, setValue] = useState(dialog.min);
  const max = dialog.max >= JAVA_MAX_INT ? null : dialog.max;
  const valid = value >= dialog.min && (max == null || value <= max);
  const submit = () => {
    if (!valid) return;
    sendInteger(gameId, value);
    close();
  };
  const [title, about] = splitMessage(dialog.message);
  return (
    <BannerShell
      gameId={gameId}
      title={<RichText text={title} />}
      sub={about ? <RichText text={about} /> : `From ${dialog.min} to ${max ?? 'any number'}`}
      aside={
        <Stepper value={value} min={dialog.min} max={max} onChange={setValue} onEnter={submit} autoFocus />
      }
      actions={[
        {
          label: 'OK',
          icon: Check,
          tone: 'primary',
          hint: 'Enter',
          disabled: !valid,
          reason: value < dialog.min ? `Choose at least ${dialog.min}` : `Choose at most ${max}`,
          onClick: submit,
        },
      ]}
    />
  );
}

/**
 * A split's rows name what they are about the way HumanPlayer does when a spell divides damage or counters among its
 * targets (and CombatGroup among blockers): a creature by its log name and ", P/T: 2/1", a player by name and
 * ", life: 11". Those endings are left off (the card on hover shows them); the rest is the row's name.
 */
const PT_TAIL = /, P\/T: (\S+)$/;
const LIFE_TAIL = /, life: -?\d+$/;
const nameOf = (message: string) => plainNames(message).replace(PT_TAIL, '').replace(LIFE_TAIL, '');
const objectIdIn = (message: string) => /object_id=['"]([^'"]+)['"]/.exec(message)?.[1] ?? null;
/** a row that is a player (by name, the server sends no id for one), or null */
function playerIn(message: string, game: GameView | null | undefined): PlayerView | null {
  if (!game || objectIdIn(message) || !LIFE_TAIL.test(message)) return null;
  const name = plainText(message).replace(LIFE_TAIL, '');
  return game.players.find((p) => p.name === name) ?? null;
}
/**
 * Whose a split's row is: combat damage names each creature as the game log does (GameLog.getColoredObjectIdName,
 * its id in the text), so its controller, or the player it names, is found on the table. Counters and mana colours
 * name no object: no one's.
 */
function ownerOf(message: string, game: GameView | null | undefined): PlayerView | null {
  const id = objectIdIn(message);
  if (!id || !game) return playerIn(message, game);
  return game.players.find((p) => p.playerId === id || id in (p.battlefield ?? {})) ?? null;
}

/** §2.11: a stepper per item beside the answers, the running total by them; sends the values joined by spaces */
function SplitBanner({
  dialog,
  game,
  gameId,
  close,
}: {
  dialog: Extract<GameDialog, { kind: 'multiAmount' }>;
  game: GameView | null | undefined;
  gameId: string;
  close: () => void;
}) {
  const [values, setValues] = useState(() => dialog.messages.map((m) => m.defaultValue));
  const total = values.reduce((a, b) => a + b, 0);
  const valid =
    values.every((v, i) => v >= dialog.messages[i]!.min && v <= dialog.messages[i]!.max) &&
    total >= dialog.min &&
    total <= dialog.max;
  const title = typeof dialog.options.title === 'string' ? dialog.options.title : 'Distribute';
  const header = typeof dialog.options.header === 'string' ? dialog.options.header : null;
  const canCancel = dialog.options.canCancel === true;
  const submit = () => {
    if (!valid) return;
    sendString(gameId, values.join(' '));
    close();
  };
  const cancel = () => {
    sendBoolean(gameId, false);
    close();
  };
  useDialogEscape(() => {
    if (canCancel) cancel();
  });
  const stepper = (i: number) => (
    <Stepper
      value={values[i]!}
      min={dialog.messages[i]!.min}
      max={dialog.messages[i]!.max}
      onChange={(v) => setValues((all) => all.map((x, j) => (j === i ? v : x)))}
      onEnter={submit}
      bare
    />
  );
  // one item: its name (a mana colour as its symbol, named on hover) and a stepper, in one outline with the options' fill, as Announce X's
  const items = dialog.messages.map((m, i) => (
    <span
      key={i}
      className="flex h-9 min-w-0 items-center gap-1 rounded-lg bg-bg-3/70 pr-0.5 pl-2.5 text-[13px] font-medium text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
    >
      {/^[WUBRG]$/.test(m.message) ? (
        <Tooltip content={MANA_BY_LETTER[m.message]?.name ?? m.message}>
          <span className="flex items-center">
            <ManaSymbol symbol={m.message} size="sm" />
          </span>
        </Tooltip>
      ) : (
        <>
          <Tooltip content={<RichText text={nameOf(m.message)} />} whenTruncated>
            <span className="max-w-48 min-w-0 truncate">
              <RichText text={nameOf(m.message)} />
            </span>
          </Tooltip>
        </>
      )}
      {stepper(i)}
    </span>
  ));
  // the rows by player, in seat order, each player's own row first, then theirs (what names no one last); a header per
  // player once there is more than one
  const groups = [...(game?.players ?? []), null]
    .map((player) => ({
      player,
      rows: dialog.messages
        .map((m, i) => ({
          i,
          owner: ownerOf(m.message, game),
          self: !!player && playerIn(m.message, game) === player,
        }))
        .filter((r) => (r.owner?.playerId ?? null) === (player?.playerId ?? null))
        .sort((a, b) => Number(b.self) - Number(a.self) || a.i - b.i)
        .map((r) => r.i),
    }))
    .filter((g) => g.rows.length)
    // the player's own amount, when they are one of the targets: beside their name in the list
    .map((g) => {
      const own = g.player
        ? g.rows.find((i) => playerIn(dialog.messages[i]!.message, game) === g.player)
        : undefined;
      return { ...g, own, rest: g.rows.filter((i) => i !== own) };
    });
  const headed = groups.filter((g) => g.player).length > 1 || groups.some((g) => g.own !== undefined);
  return (
    <BannerShell
      gameId={gameId}
      // how much is given so far by the question, as a choice of several cards counts its picks ("(1 of 2)")
      title={
        <>
          {header ? <RichText text={nameOf(header)} /> : title}{' '}
          <span className="tabular">
            ({total} of {dialog.max})
          </span>
        </>
      }
      sub={header ? title : undefined}
      aside={
        <>
          <Options
            items={groups.flatMap((g) => g.rows.map((i) => items[i]))}
            // a row gives way no further than a readable name: below that, the list
            least={230}
            crowded={
              // the amounts by player, once more than one; the question and total stay in the bar
              <CrowdedPanel label={`Set the ${items.length} amounts`} className="w-80 p-3">
                <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto [&>span]:justify-between">
                  {groups.map((g) => (
                    <Fragment key={g.player?.playerId ?? ''}>
                      {headed ? (
                        <h4 className="flex min-h-9 items-center gap-2 px-0.5 pt-1 text-[11px] font-semibold tracking-wide text-fg-2 uppercase first:pt-0">
                          {g.player?.name ?? 'Other'}
                          <span className="h-px flex-1 bg-line" />
                          {g.own !== undefined ? (
                            <span className="text-[13px] tracking-normal normal-case">{stepper(g.own)}</span>
                          ) : null}
                        </h4>
                      ) : null}
                      {(headed ? g.rest : g.rows).map((i) => items[i])}
                    </Fragment>
                  ))}
                </div>
              </CrowdedPanel>
            }
          />
        </>
      }
      actions={[
        ...(canCancel
          ? [
              {
                label: 'Cancel',
                icon: X,
                hint: 'Esc',
                onClick: cancel,
              },
            ]
          : []),
        {
          label: 'OK',
          icon: Check,
          tone: 'primary',
          hint: 'Enter',
          disabled: !valid,
          reason:
            total < dialog.min
              ? `Give out at least ${dialog.min} in all (${total} so far)`
              : total > dialog.max
                ? `Give out at most ${dialog.max} in all (${total} now)`
                : 'Each amount must stay within its own limits',
          onClick: submit,
        },
      ]}
    />
  );
}

/** §2.9: the piles lie in the side panel (ChoiceCards), each with its size; the answer names them (Pile 1 sends true) */
function PileBanner({
  dialog,
  gameId,
  close,
}: {
  dialog: Extract<GameDialog, { kind: 'pile' }>;
  gameId: string;
  close: () => void;
}) {
  const choose = (first: boolean) => {
    sendBoolean(gameId, first);
    close();
  };
  useBannerKeys((e) => {
    if (isTypingTarget(e.target)) return false;
    if (e.key === '1' || e.key === '2') return (choose(e.key === '1'), true);
    return false;
  });
  const [title, about] = splitMessage(dialog.message);
  return (
    <BannerShell
      gameId={gameId}
      title={<RichText text={title} />}
      sub={about ? <RichText text={about} /> : 'The piles are in the side panel'}
      actions={[
        { label: 'Pile 1', tone: 'option', hint: '1', onClick: () => choose(true) },
        { label: 'Pile 2', tone: 'option', hint: '2', onClick: () => choose(false) },
      ]}
    />
  );
}

/* ------------------------------------------------------------ trigger order */

/** §4.4: a triggered ability's right-click menu in the side panel, to always order it (or its text) first or last */
export function TriggerOrderMenu({
  gameId,
  ability,
  trigger,
}: {
  gameId: string;
  ability: AbilityView;
  trigger: ReactNode;
}) {
  const name = ability.sourceCard?.name ?? ability.sourceName ?? '';
  const rule = (ability.rules ?? [])[0];
  const ruleText = rule ? rule.replaceAll('{this}', name) : null;
  const clear = () => useGames.getState().clearDialog(gameId);
  // what to remember, then answer this order with it: first sends this ability, last sends none
  const always = (
    action: Parameters<typeof rememberServer>[1],
    data: Parameters<typeof rememberServer>[2],
    subject: string,
    label: string,
    first: boolean,
  ) => {
    rememberServer(gameId, action, data, subject, label);
    sendUUID(gameId, first ? ability.id : null);
    clear();
  };
  return (
    <ContextMenu trigger={trigger}>
      <ContextItem
        onSelect={() =>
          always('TRIGGER_AUTO_ORDER_ABILITY_FIRST', { uuid: ability.id }, name, `${name} first`, true)
        }
      >
        Always put this ability first on the stack
      </ContextItem>
      <ContextItem
        onSelect={() =>
          always('TRIGGER_AUTO_ORDER_ABILITY_LAST', { uuid: ability.id }, name, `${name} last`, false)
        }
      >
        Always put this ability last on the stack
      </ContextItem>
      <ContextItem
        disabled={!ruleText}
        reason="This ability has no rules text to match"
        onSelect={() =>
          ruleText && always('TRIGGER_AUTO_ORDER_NAME_FIRST', { string: ruleText }, ruleText, 'First', true)
        }
      >
        Always put abilities with this text first
      </ContextItem>
      <ContextItem
        disabled={!ruleText}
        reason="This ability has no rules text to match"
        onSelect={() =>
          ruleText && always('TRIGGER_AUTO_ORDER_NAME_LAST', { string: ruleText }, ruleText, 'Last', false)
        }
      >
        Always put abilities with this text last
      </ContextItem>
      <ContextSeparator />
      <ContextItem
        onSelect={() => {
          useRemember.getState().forgetKind(gameId, 'triggerOrder');
          clear();
        }}
      >
        Reset all trigger order settings
      </ContextItem>
    </ContextMenu>
  );
}
