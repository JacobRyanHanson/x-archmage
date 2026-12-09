/**
 * Choices the server asks for outside the prompt bar (§2.7–§2.11). They float over the battlefield only, so the
 * prompt and hand stay reachable, and can be hidden with "Peek" to look at the board. Responses are exactly the
 * old client's (see each component).
 */
import clsx from 'clsx';
import { Eye, Search } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { AbilityView, CardView, CardsView, ChoiceHintType, ChoiceImpl } from '@/bridge/types';
import { CardLink } from '@/components/mtg/CardLink';
import { COLORLESS, MANA_BY_LETTER, MANA_COLORS } from '@/components/mtg/manaColors';
import { ManaSymbol, plainText, RichText } from '@/components/mtg/RichText';
import { ContextItem, ContextMenu, ContextSeparator } from '@/components/ui/menu';
import { Button, Input, Kbd, Tooltip } from '@/components/ui/primitives';
import { useGames, type GameDialog, type GameSession } from '@/state/games';
import { playerAction, sendBoolean, sendInteger, sendString, sendUUID } from './actions';
import { ZoneCard } from './cards';
import { isModal, useDialogEscape } from './layers';
import { NO_MARKS } from './model';
import { useTable } from './table-store';

const CHOOSE_OPTION_DONE_ID = '33e72ad6-17ae-4bfb-a097-6e7aa06b49e9';
const CHOOSE_OPTION_CANCEL_ID = '0125bd0c-5610-4eba-bc80-fc6d0a7b9de6';
const JAVA_MAX_INT = 2147483647;

export function GameDialogs({ session }: { session: GameSession }) {
  const dialog = session.dialog;
  const peeking = useTable((s) => s.peeking);
  const setPeeking = useTable((s) => s.setPeeking);
  const close = () => useGames.getState().clearDialog(session.gameId);

  useEffect(() => setPeeking(false), [dialog?.messageId, setPeeking]);

  const modal = isModal(dialog);
  return (
    <AnimatePresence>
      {dialog && !peeking ? (
        <motion.div
          key={`${dialog.kind}:${dialog.messageId}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.12 } }}
          className={clsx(
            'absolute inset-0 z-30 flex items-center justify-center p-6',
            modal ? 'bg-bg-0/55 backdrop-blur-[2px]' : 'pointer-events-none',
          )}
        >
          <motion.div
            initial={{ y: 12, scale: 0.98 }}
            animate={{ y: 0, scale: 1 }}
            transition={{ duration: 0.28, ease: [0.05, 0.7, 0.1, 1] }}
            className="pointer-events-auto flex max-h-full max-w-[min(1100px,100%)] min-w-[360px] flex-col overflow-hidden rounded-lg bg-bg-2/97 shadow-modal backdrop-blur-md"
            role="dialog"
            aria-modal={modal}
          >
            <DialogBody dialog={dialog} session={session} close={close} />
          </motion.div>
        </motion.div>
      ) : null}
      {dialog && peeking ? (
        <motion.button
          key="peek"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          onClick={() => setPeeking(false)}
          className="absolute bottom-4 left-1/2 z-30 flex h-9 -translate-x-1/2 items-center gap-2 rounded-full bg-accent px-4 text-sm font-medium text-on-accent shadow-pop"
        >
          <Eye className="size-4" /> Back to the choice
        </motion.button>
      ) : null}
    </AnimatePresence>
  );
}

function DialogBody({
  dialog,
  session,
  close,
}: {
  dialog: GameDialog;
  session: GameSession;
  close: () => void;
}) {
  switch (dialog.kind) {
    case 'ability':
      return <AbilityPicker dialog={dialog} gameId={session.gameId} close={close} />;
    case 'choice':
      return <ChoiceDialog dialog={dialog} gameId={session.gameId} close={close} />;
    case 'pile':
      return <PileDialog dialog={dialog} gameId={session.gameId} close={close} />;
    case 'amount':
      return <AmountDialog dialog={dialog} gameId={session.gameId} close={close} />;
    case 'multiAmount':
      return <MultiAmountDialog dialog={dialog} gameId={session.gameId} close={close} />;
    case 'targetCards':
      return <TargetCardsDialog dialog={dialog} session={session} />;
  }
}

function Frame({
  title,
  sub,
  children,
  footer,
  peek = true,
}: {
  title: ReactNode;
  sub?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  peek?: boolean;
}) {
  const setPeeking = useTable((s) => s.setPeeking);
  return (
    <>
      <header className="flex items-start gap-4 px-5 pt-4 pb-3">
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-fg">{title}</h2>
          {sub ? <p className="mt-0.5 text-xs text-fg-2">{sub}</p> : null}
        </div>
        {peek ? (
          <Button variant="ghost" size="sm" onClick={() => setPeeking(true)}>
            <Eye className="size-3.5" /> Peek
          </Button>
        ) : null}
      </header>
      <div className="min-h-0 flex-1 overflow-auto px-5 pb-4">{children}</div>
      {footer ? (
        // as in every dialog: the answer buttons split the width; notes (a total, the special checkbox) keep their size
        <footer className="flex items-center justify-end gap-2 border-t border-line bg-bg-1/60 px-5 py-3 [&>button]:min-w-24 [&>button:not(.mr-auto)]:flex-1">
          {footer}
        </footer>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------ ability picker */

/** §2.7: one row per choice in server order; client adds Cancel (sends false) when the server didn't. */
function AbilityPicker({
  dialog,
  gameId,
  close,
}: {
  dialog: Extract<GameDialog, { kind: 'ability' }>;
  gameId: string;
  close: () => void;
}) {
  const items: { id: string | null; text: string }[] = dialog.choices.map(([id, text]) => ({ id, text }));
  if (!items.some((i) => i.id === CHOOSE_OPTION_CANCEL_ID)) items.push({ id: null, text: 'Cancel' });

  const pick = (id: string | null) => {
    if (id) sendUUID(gameId, id);
    else sendBoolean(gameId, false);
    close();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (/^[1-9]$/.test(e.key)) {
        const item = items.find((i) => i.text.startsWith(`${e.key}.`));
        if (item) {
          e.preventDefault();
          pick(item.id);
        }
      } else if (e.key === ' ' || e.key === 'Enter') {
        const done = items.find((i) => i.id === CHOOSE_OPTION_DONE_ID);
        if (done) {
          e.preventDefault();
          pick(done.id);
        }
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        const cancel = items.find((i) => i.id === CHOOSE_OPTION_CANCEL_ID);
        if (cancel) pick(cancel.id);
        else sendBoolean(gameId, false); // old client: client-side Cancel via Backspace does not hide the picker
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  return (
    <Frame
      title={dialog.message ? <RichText text={dialog.message} /> : 'Choose spell or ability to play'}
      sub="Click or press the number"
      peek={false}
    >
      <ul className="flex w-[440px] max-w-full flex-col gap-1">
        {items.map((item, i) => {
          const numbered = /^(\d)\.\s*/.exec(item.text);
          const text = item.text.charAt(0).toUpperCase() + item.text.slice(1);
          const special =
            item.id === CHOOSE_OPTION_CANCEL_ID || item.id === null || item.id === CHOOSE_OPTION_DONE_ID;
          return (
            <li key={item.id ?? `cancel-${i}`}>
              <button
                type="button"
                onClick={() => pick(item.id)}
                className={clsx(
                  'flex w-full items-start gap-3 rounded-md px-3 py-2.5 text-left text-[13.5px] transition-colors',
                  special ? 'text-fg-2 hover:bg-white/5' : 'bg-bg-3/60 text-fg hover:bg-bg-4',
                )}
              >
                {numbered ? <Kbd className="mt-px">{numbered[1]}</Kbd> : null}
                <span className="min-w-0 flex-1">
                  <RichText text={numbered ? text.slice(numbered[0].length) : text} />
                </span>
                {item.id === CHOOSE_OPTION_DONE_ID ? <Kbd>Space</Kbd> : null}
                {item.id === CHOOSE_OPTION_CANCEL_ID || item.id === null ? <Kbd>⌫</Kbd> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </Frame>
  );
}

/* ------------------------------------------------------------ choice */

/** a mana colour choice's symbol, by the colour's name */
const MANA_CHOICE: Record<string, string> = Object.fromEntries(
  [...MANA_COLORS, COLORLESS].map((c) => [c.name, c.letter]),
);

/**
 * A choice's hover hint (PickChoiceDialog.choiceHintShow): the choice's hint type with the item's value as the
 * hint, unless the item has its own [type, hint]. Text shows in a tooltip, cards, dungeons and game objects as
 * the card.
 */
function withHint(choice: ChoiceImpl, row: { key: string; value: string }, item: ReactElement) {
  const own = choice.hintData?.[row.key];
  const type = (own?.[0] ?? choice.hintType) as ChoiceHintType;
  const hint = own?.[1] ?? row.value;
  if (!hint) return item;
  switch (type) {
    case 'CARD':
    case 'CARD_DUNGEON':
      return (
        <CardLink name={hint} kind={type} block>
          {item}
        </CardLink>
      );
    case 'GAME_OBJECT':
      return (
        <CardLink objectId={hint} block>
          {item}
        </CardLink>
      );
    default:
      // the item's own text needs no tooltip repeating it
      return plainText(hint) === plainText(row.value) ? (
        item
      ) : (
        <Tooltip content={<RichText text={hint} />} side="right">
          {item}
        </Tooltip>
      );
  }
}

/** §2.8 PickChoiceDialog: key or value list, search, sort, special checkbox; sends "#"-prefixed when special. */
function ChoiceDialog({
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
  const [search, setSearch] = useState(choice.searchText ?? '');
  const [selected, setSelected] = useState<string | null>(null);
  const [special, setSpecial] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const rows = useMemo(() => {
    const base: { key: string; value: string }[] = keyed
      ? (choice.keyChoicesOrder?.length ? choice.keyChoicesOrder : Object.keys(choice.keyChoices)).map(
          (key) => ({
            key,
            value: choice.keyChoices[key] ?? key,
          }),
        )
      : (choice.choices ?? []).map((value) => ({ key: value, value }));
    const sortData = choice.sortData ?? {};
    if (Object.keys(sortData).length) {
      base.sort((a, b) => (sortData[a.key] ?? 0) - (sortData[b.key] ?? 0) || a.value.localeCompare(b.value));
    }
    return base;
  }, [choice, keyed]);

  const filtered =
    choice.searchEnabled && search
      ? rows.filter((r) => r.value.toLowerCase().includes(search.toLowerCase()))
      : rows;

  const submit = (key: string | null) => {
    let chosen = key;
    if (!chosen && filtered.length === 1) chosen = filtered[0]!.key;
    if (!chosen) {
      if (choice.specialEnabled && choice.specialCanBeEmpty && special) {
        sendString(gameId, null);
        close();
      }
      return; // OK does nothing without a selection
    }
    sendString(gameId, `${special ? '#' : ''}${chosen}`);
    close();
  };
  const cancel = () => {
    if (choice.required) return;
    sendString(gameId, null);
    close();
  };

  useEffect(() => {
    if (choice.searchEnabled) searchRef.current?.focus();
  }, [choice.searchEnabled]);

  // Esc cancels (when not required) wherever the focus is, as the old dialog's binding did (§2.8)
  useDialogEscape(cancel);

  return (
    <Frame
      title={choice.message ? <RichText text={choice.message} /> : 'Make a choice'}
      sub={choice.subMessage ? <RichText text={choice.subMessage} /> : undefined}
      footer={
        <>
          {choice.specialEnabled ? (
            <SpecialHint hint={choice.specialHint}>
              <label className="mr-auto flex items-center gap-2 text-xs text-fg-2">
                <input
                  type="checkbox"
                  checked={special}
                  onChange={(e) => setSpecial(e.target.checked)}
                  className="accent-[var(--color-accent)]"
                />
                {choice.specialText}
              </label>
            </SpecialHint>
          ) : null}
          {!choice.required ? <Button onClick={cancel}>Cancel</Button> : null}
          <Button variant="primary" onClick={() => submit(selected)}>
            Choose
          </Button>
        </>
      }
    >
      <div className="flex w-[460px] max-w-full flex-col gap-2">
        {choice.searchEnabled ? (
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-fg-muted" />
            <Input
              ref={searchRef}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit(selected)}
              placeholder="Search"
              className="h-9 pl-8"
            />
          </div>
        ) : null}
        <ul role="listbox" className="flex max-h-[50vh] flex-col gap-0.5 overflow-y-auto">
          {filtered.map((row) => {
            const mana = choice.manaColorChoice ? MANA_CHOICE[row.value] : undefined;
            const button = (
              <button
                type="button"
                role="option"
                aria-selected={selected === row.key}
                onClick={() => setSelected(row.key)}
                onDoubleClick={() => submit(row.key)}
                className={clsx(
                  'flex h-9 w-full items-center gap-2.5 rounded-sm px-3 text-left text-[13.5px] transition-colors',
                  selected === row.key
                    ? 'bg-accent/15 text-fg ring-1 ring-accent/60'
                    : 'text-fg-2 hover:bg-white/5 hover:text-fg',
                )}
              >
                {mana ? <ManaSymbol symbol={mana} size="sm" /> : null}
                <span className="truncate">
                  <RichText text={row.value} />
                </span>
              </button>
            );
            return <li key={row.key}>{withHint(choice, row, button)}</li>;
          })}
          {!filtered.length ? (
            <li className="py-6 text-center text-xs text-fg-muted">Nothing matches “{search}”</li>
          ) : null}
        </ul>
      </div>
    </Frame>
  );
}

/* ------------------------------------------------------------ piles */

/** §2.9: Pile 1 → true, Pile 2 → false; clicks on cards still send their ids. */
function PileDialog({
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
  return (
    <Frame title={<RichText text={dialog.message} />}>
      <div className="grid grid-cols-2 gap-4">
        {[dialog.pile1, dialog.pile2].map((pile, i) => (
          <div key={i} className="flex flex-col gap-3 rounded-md bg-bg-1/70 p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-fg">
                Pile {i + 1}{' '}
                <span className="tabular font-normal text-fg-muted">
                  · {Object.keys(pile ?? {}).length} cards
                </span>
              </span>
              <Button variant={i === 0 ? 'primary' : 'secondary'} size="sm" onClick={() => choose(i === 0)}>
                Choose pile {i + 1}
              </Button>
            </div>
            <CardGrid gameId={gameId} cards={pile} width={104} />
          </div>
        ))}
      </div>
    </Frame>
  );
}

/* ------------------------------------------------------------ amounts */

/** §2.10: spinner min..max starting at min; no cancel. */
function AmountDialog({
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
  return (
    <Frame
      title={<RichText text={dialog.message} />}
      sub={`From ${dialog.min} to ${max ?? 'any'}`}
      footer={
        <Button variant="primary" disabled={!valid} onClick={submit}>
          OK
        </Button>
      }
    >
      <Stepper value={value} min={dialog.min} max={max} onChange={setValue} onEnter={submit} autoFocus />
    </Frame>
  );
}

/** §2.11: one row per message, totals within [min,max]; sends values joined by a space. */
function MultiAmountDialog({
  dialog,
  gameId,
  close,
}: {
  dialog: Extract<GameDialog, { kind: 'multiAmount' }>;
  gameId: string;
  close: () => void;
}) {
  const [values, setValues] = useState(() => dialog.messages.map((m) => m.defaultValue));
  const total = values.reduce((a, b) => a + b, 0);
  const rowsValid = values.every((v, i) => v >= dialog.messages[i]!.min && v <= dialog.messages[i]!.max);
  const valid = rowsValid && total >= dialog.min && total <= dialog.max;
  const title = typeof dialog.options.title === 'string' ? dialog.options.title : 'Distribute';
  const header = typeof dialog.options.header === 'string' ? dialog.options.header : null;
  const canCancel = dialog.options.canCancel === true;
  return (
    <Frame
      title={title}
      sub={header ? <RichText text={header} /> : undefined}
      footer={
        <>
          <span className={clsx('tabular mr-auto text-xs', valid ? 'text-fg-2' : 'text-warning')}>
            {total} out of {dialog.max}
          </span>
          {canCancel ? (
            <Button
              onClick={() => {
                sendBoolean(gameId, false);
                close();
              }}
            >
              Cancel
            </Button>
          ) : null}
          <Button
            variant="primary"
            disabled={!valid}
            onClick={() => {
              sendString(gameId, values.join(' '));
              close();
            }}
          >
            OK
          </Button>
        </>
      }
    >
      <div className="flex w-[420px] max-w-full flex-col gap-2">
        {dialog.messages.map((m, i) => (
          <div key={i} className="flex items-center gap-3">
            <span className="min-w-0 flex-1 text-sm text-fg">
              {/^[WUBRG]$/.test(m.message) ? (
                <span className="flex items-center gap-2">
                  <ManaSymbol symbol={m.message} size="sm" />
                  {MANA_BY_LETTER[m.message]?.name}
                </span>
              ) : (
                <RichText text={m.message} />
              )}
            </span>
            <Stepper
              value={values[i]!}
              min={m.min}
              max={m.max}
              onChange={(v) => setValues((all) => all.map((x, j) => (j === i ? v : x)))}
            />
          </div>
        ))}
      </div>
    </Frame>
  );
}

function Stepper({
  value,
  min,
  max,
  onChange,
  onEnter,
  autoFocus,
}: {
  value: number;
  min: number;
  max: number | null;
  onChange: (value: number) => void;
  onEnter?: () => void;
  autoFocus?: boolean;
}) {
  const clamp = (v: number) => Math.max(min, max == null ? v : Math.min(max, v));
  return (
    <div className="flex items-center gap-1">
      <Button
        size="icon-sm"
        onClick={() => onChange(clamp(value - 1))}
        disabled={value <= min}
        aria-label="Decrease"
      >
        −
      </Button>
      <input
        type="number"
        value={value}
        autoFocus={autoFocus}
        min={min}
        max={max ?? undefined}
        onChange={(e) =>
          onChange(Number.isFinite(e.target.valueAsNumber) ? Math.trunc(e.target.valueAsNumber) : min)
        }
        onKeyDown={(e) => e.key === 'Enter' && onEnter?.()}
        className="tabular h-8 w-16 rounded-sm bg-bg-0/60 text-center text-sm text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)] outline-none focus:shadow-[inset_0_0_0_1px_var(--color-accent)] [&::-webkit-inner-spin-button]:appearance-none"
      />
      <Button
        size="icon-sm"
        onClick={() => onChange(clamp(value + 1))}
        disabled={max != null && value >= max}
        aria-label="Increase"
      >
        +
      </Button>
    </div>
  );
}

/* ------------------------------------------------------------ target cards */

/**
 * §2.4: cards to choose from (library search, triggered-ability order, ...). possibleTargets yellow, chosenTargets
 * green; every card click is sent and the server decides. Done/Cancel stay in the prompt bar.
 */
function TargetCardsDialog({
  dialog,
  session,
}: {
  dialog: Extract<GameDialog, { kind: 'targetCards' }>;
  session: GameSession;
}) {
  const options = session.options ?? {};
  const possible = new Set((options.possibleTargets as string[] | undefined) ?? []);
  const chosen = new Set((options.chosenTargets as string[] | undefined) ?? []);
  const pickAbility = options.queryType === 'PICK_ABILITY';
  const cards = Object.values(dialog.cards ?? {});
  return (
    <Frame
      title={<RichText text={dialog.message} />}
      sub={pickAbility ? 'Right-click an ability to always order it first or last' : `${cards.length} cards`}
    >
      <div className="flex max-w-[1000px] flex-wrap justify-center gap-3 pt-1">
        {cards.map((card) => {
          const marks = { ...NO_MARKS, choosable: possible.has(card.id), selected: chosen.has(card.id) };
          const source = (card as AbilityView).sourceCard;
          const shown: CardView = source ? { ...source, id: card.id } : card;
          const tile = (
            <ZoneCard key={card.id} gameId={session.gameId} card={shown} marks={marks} width={136}>
              {source ? (
                <span className="absolute inset-x-1 bottom-1 line-clamp-3 rounded-[4px] bg-bg-0/90 px-1.5 py-1 text-left text-[10.5px] leading-snug text-fg">
                  <RichText text={(card.rules ?? [])[0]} self={card.displayName || card.name} />
                </span>
              ) : null}
            </ZoneCard>
          );
          if (!pickAbility) return tile;
          return (
            <TriggerOrderMenu
              key={card.id}
              gameId={session.gameId}
              ability={card as AbilityView}
              trigger={tile}
            />
          );
        })}
      </div>
    </Frame>
  );
}

/** §4.4 triggered-ability order popup. */
function TriggerOrderMenu({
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
  return (
    <ContextMenu trigger={trigger}>
      <ContextItem
        onSelect={() => {
          playerAction(gameId, 'TRIGGER_AUTO_ORDER_ABILITY_FIRST', { uuid: ability.id });
          sendUUID(gameId, ability.id);
          clear();
        }}
      >
        Always put this ability first on the stack
      </ContextItem>
      <ContextItem
        onSelect={() => {
          playerAction(gameId, 'TRIGGER_AUTO_ORDER_ABILITY_LAST', { uuid: ability.id });
          sendUUID(gameId, null);
          clear();
        }}
      >
        Always put this ability last on the stack
      </ContextItem>
      <ContextItem
        disabled={!ruleText}
        onSelect={() => {
          if (!ruleText) return;
          playerAction(gameId, 'TRIGGER_AUTO_ORDER_NAME_FIRST', { string: ruleText });
          sendUUID(gameId, ability.id);
          clear();
        }}
      >
        Always put abilities with this text first
      </ContextItem>
      <ContextItem
        disabled={!ruleText}
        onSelect={() => {
          if (!ruleText) return;
          playerAction(gameId, 'TRIGGER_AUTO_ORDER_NAME_LAST', { string: ruleText });
          sendUUID(gameId, null);
          clear();
        }}
      >
        Always put abilities with this text last
      </ContextItem>
      <ContextSeparator />
      <ContextItem
        onSelect={() => {
          playerAction(gameId, 'TRIGGER_AUTO_ORDER_RESET_ALL');
          clear();
        }}
      >
        Reset all trigger order settings
      </ContextItem>
    </ContextMenu>
  );
}

export function CardGrid({
  gameId,
  cards,
  width = 112,
}: {
  gameId: string | null;
  cards: CardsView | null | undefined;
  width?: number;
}) {
  const list = Object.values(cards ?? {});
  if (!list.length) return <p className="py-6 text-center text-xs text-fg-muted">No cards</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {list.map((card) => (
        <ZoneCard key={card.id} gameId={gameId} card={card} marks={NO_MARKS} width={width} />
      ))}
    </div>
  );
}

/** the choice's special checkbox explains itself on hover, when the server gives a hint */
function SpecialHint({ hint, children }: { hint: string | null | undefined; children: ReactElement }) {
  return hint ? <Tooltip content={<RichText text={hint} />}>{children}</Tooltip> : children;
}
