/**
 * Large card preview after a hover delay (Arena/MTGO): straight above the element it was asked to stand over (a card
 * raised from your hand) when that fits, else beside the cursor on whichever side has room, kept inside the window,
 * so it never covers what you are pointing at. Holding the enlarge key (Q or Alt+E, set in Preferences → Hotkeys)
 * zooms to full height. Rules text is shown from live server data, so modified cards (lost abilities, counters,
 * changed types) read correctly.
 *
 * Middle-clicking a card (or a card's name in text) pins its preview: it stays open, ignores hover, and accepts the
 * pointer so rules terms and symbols can be hovered for explanations. Middle-clicking it again, clicking anywhere else
 * or Esc (layers.ts) closes it. A card with another side shows it small under the card; the flip key, or clicking that
 * small card once pinned, turns the preview over to it (faces.ts).
 */
import { plural } from '@/lib/text';
import clsx from 'clsx';
import { FlipHorizontal2, Pin } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { CardView, GameView, PermanentView } from '@/bridge/types';
import { CardImage } from '@/components/mtg/CardImage';
import { CARD_RATIO } from '@/components/mtg/cardGeometry';
import { KEYWORDS } from '@/components/mtg/glossary';
import { HintTarget, ManaCost, RichText, Term } from '@/components/mtg/RichText';
import { TermHintContext, type TermHint } from '@/components/mtg/termHint';
import { FLIP_PILL, flipsUpsideDown, otherFaceName, otherFaceOf } from '@/components/mtg/faces';
import { KeyHint } from '@/components/ui/KeyHint';
import { useTypeLine } from '@/components/mtg/typeLine';
import { shortcutOf } from '@/state/hotkeys';
import { Tooltip } from '@/components/ui/primitives';
import { CounterPills } from './cards';
import { LETHAL_COMMANDER_DAMAGE, splitCommanderInfo, type CommanderInfo } from './commanderInfo';
import { findCard, PT_COUNTERS, showsPT, shownPT } from './model';
import { observeSize } from './resize';
import { useTable } from './table-store';

export function Inspector({ game }: { game: GameView }) {
  const inspected = useTable((s) => s.inspected);
  const zoomed = useTable((s) => s.zoomed);
  const pinned = useTable((s) => s.pinned);
  const otherSide = useTable((s) => s.otherSide);
  // the card as the game has it now, so a pinned preview follows the game (tapping, counters, damage)
  const card = inspected ? (findCard(game, inspected.card.id) ?? inspected.card) : null;
  const box = useRef<HTMLDivElement>(null);
  /** the card image's column: a preview over a raised hand card centres its card, not the whole preview */
  const image = useRef<HTMLDivElement>(null);
  /** where the preview sits (its top-left corner, window px) */
  const at = useRef({ left: 0, top: 0 });
  /** a pinned preview the player has dragged stays where they put it */
  const dragged = useRef(false);
  const moveTo = (left: number, top: number) => {
    const el = box.current;
    if (!el) return;
    at.current = { left, top };
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  };
  // beside the cursor (it flips to the other side, which also turns the card toward the cursor)
  const [flipped, setFlipped] = useState(false);

  useEffect(() => {
    if (!pinned) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Element | null;
      // a middle click on a card pins or unpins it itself (pinHandler, CardLink)
      if (event.button === 1 && target?.closest?.('[data-object-id], [data-hand-hit], [data-card-link]'))
        return;
      if (!target?.closest?.('[data-inspector], [data-keeps-preview]')) useTable.getState().unpin();
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [pinned]);

  // follows the pointer (set directly on the element, no re-render per move); a pinned preview stays put
  const place = useCallback(() => {
    const el = box.current;
    if (!el) return;
    const { x, y } = pointer;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const vw = document.documentElement.clientWidth;
    const vh = document.documentElement.clientHeight;
    // over its anchor (a card raised from your hand): the preview's card straight above it, clear of the hand, the
    // rules beside it on whichever side has the room (when the window is tall enough)
    const anchor = useTable.getState().inspected?.anchor;
    if (anchor?.isConnected) {
      const r = anchor.getBoundingClientRect();
      const above = r.top - CURSOR_GAP / 2 - h;
      if (above >= EDGE) {
        const cardWidth = image.current?.offsetWidth ?? w;
        const centre = r.left + r.width / 2;
        const toRight = centre - cardWidth / 2 + w <= vw - EDGE;
        const left = toRight ? centre - cardWidth / 2 : centre + cardWidth / 2 - w;
        moveTo(Math.min(Math.max(EDGE, left), vw - EDGE - w), above);
        setFlipped(!toRight);
        return;
      }
    }
    // the side with room, preferring the right; when neither has it, the roomier one
    const right = x + CURSOR_GAP + w <= vw - EDGE || vw - x >= x;
    const left = right ? Math.min(x + CURSOR_GAP, vw - EDGE - w) : Math.max(EDGE, x - CURSOR_GAP - w);
    const top = Math.min(Math.max(EDGE, y - h * 0.4), vh - EDGE - h);
    moveTo(left, Math.max(EDGE, top));
    setFlipped(!right);
  }, []);
  const shown = card !== null;

  // a pinned preview can be dragged anywhere by any of its panels (kept inside the window)
  const drag = (event: React.PointerEvent<HTMLDivElement>) => {
    const el = box.current;
    // a button in it (the other side's flip) is pressed, not dragged
    if (!pinned || !el || event.button !== 0 || (event.target as Element).closest('button')) return;
    event.preventDefault(); // no text selection while dragging
    const from = { x: event.clientX, y: event.clientY, ...at.current };
    const target = event.target as Element;
    target.setPointerCapture(event.pointerId);
    const move = (e: PointerEvent) => {
      const vw = document.documentElement.clientWidth;
      const vh = document.documentElement.clientHeight;
      const left = Math.min(
        Math.max(EDGE - el.offsetWidth + DRAG_KEEP, from.left + e.clientX - from.x),
        vw - DRAG_KEEP,
      );
      const top = Math.min(Math.max(EDGE, from.top + e.clientY - from.y), vh - DRAG_KEEP);
      moveTo(left, top);
      dragged.current = true;
    };
    const end = () => {
      target.removeEventListener('pointermove', move as EventListener);
      target.removeEventListener('pointerup', end);
      target.removeEventListener('pointercancel', end);
    };
    target.addEventListener('pointermove', move as EventListener);
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  };
  // put in place once as it appears. A click before the hover delay pins a preview that was never shown: it goes
  // beside the pointer too, not wherever the last one stood (over a player card you may need to click next)
  useLayoutEffect(() => {
    if (shown) place();
  }, [shown, place]);
  // a pinned preview that gets a new size (its content arriving after it was placed, or turned to its other side)
  // is placed again, until it has been dragged somewhere of the player's choosing
  useLayoutEffect(() => {
    if (!shown || !pinned) {
      dragged.current = false;
      return;
    }
    const el = box.current;
    return el ? observeSize(el, () => (dragged.current ? undefined : place())) : undefined;
  }, [shown, pinned, place]);
  // then it follows the pointer, until it is pinned
  useLayoutEffect(() => {
    if (!shown || pinned) return;
    let frame = 0;
    const move = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };
    window.addEventListener('pointermove', move, { passive: true });
    const unobserve = box.current ? observeSize(box.current, place) : undefined;
    return () => {
      window.removeEventListener('pointermove', move);
      cancelAnimationFrame(frame);
      unobserve?.();
    };
  }, [shown, pinned, place]);

  return createPortal(
    <div
      ref={box}
      onPointerDown={drag}
      className={clsx(
        'pointer-events-none fixed top-0 left-0 z-40 will-change-transform',
        pinned && '[&_[data-inspector]]:cursor-grab [&_[data-inspector]]:active:cursor-grabbing',
      )}
    >
      <AnimatePresence mode="wait">
        {card ? (
          <motion.div
            key={`${card.id}:${otherSide}`}
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
            transition={{ duration: 0.16, ease: [0.05, 0.7, 0.1, 1] }}
            className={clsx('flex items-start gap-3', flipped && 'flex-row-reverse')}
          >
            <InspectorBody
              card={card}
              otherSide={otherSide}
              zoomed={zoomed}
              pinned={pinned}
              imageRef={image}
            />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>,
    document.body,
  );
}

/** the last pointer position, kept for every preview (one listener for the page's lifetime) */
const pointer = { x: 0, y: 0 };
if (typeof window !== 'undefined')
  window.addEventListener(
    'pointermove',
    (e) => {
      pointer.x = e.clientX;
      pointer.y = e.clientY;
    },
    { passive: true, capture: true },
  );
/** px between the cursor and the preview, and the least it keeps from the window's edges */
const CURSOR_GAP = 24;
const EDGE = 8;
/** how much of a dragged preview must stay on screen */
const DRAG_KEEP = 80;

const panel =
  'rounded-lg bg-bg-1 p-3.5 shadow-[inset_0_0_0_1px_var(--color-line),0_12px_32px_rgb(0_0_0/0.55)]';

function InspectorBody({
  card,
  otherSide,
  zoomed,
  pinned,
  imageRef,
}: {
  card: CardView;
  /** show the card's other side (faces.ts) */
  otherSide: boolean;
  zoomed: boolean;
  pinned: boolean;
  imageRef: React.Ref<HTMLDivElement>;
}) {
  // the glossary term under the pointer, explained in its own panel under the card text
  const [hint, setHint] = useState<TermHint | null>(null);
  // the side shown: the card, or its other side (a flip card's is itself upside down)
  const other = otherFaceOf(card);
  const upsideDown = flipsUpsideDown(card);
  const turnable = !!other || upsideDown;
  const face = otherSide && other ? other : card;
  const faceName = otherSide && upsideDown ? card.alternateName : face.displayName || face.name;
  // the board state (damage, counters) belongs to the card as it is in play, not to its other side
  const permanent = (face === card ? card : {}) as Partial<PermanentView>;
  const typeLine = useTypeLine(face);
  // a commander's casts and combat damage are a section of their own, not rules
  const { info: commander, rules } = splitCommanderInfo(face.rules ?? []);
  const width = zoomed ? 'min(46vh, 420px)' : 'min(34vh, 300px)';
  // only the visible pieces take the pointer (and count as "inside"); the gaps between them are click-through
  const hit = pinned ? { 'data-inspector': '', className: 'pointer-events-auto' } : {};
  return (
    <>
      <div ref={imageRef} className="flex flex-col items-start gap-2">
        <div {...hit} className={clsx('relative', pinned && 'pointer-events-auto')}>
          <CardImage
            card={face}
            version="large"
            displayWidth={zoomed ? 420 : 300}
            shaped
            className="shadow-[0_24px_60px_rgb(0_0_0/0.65),0_0_0_1px_var(--color-line-strong)]"
            style={{ width, rotate: otherSide && upsideDown ? '180deg' : undefined }}
          />
          {/* on the card's corner, clear of the rules text, so pinning never moves or re-wraps anything */}
          {/* its explanation shows in the hint panel under the rules, like a rules term's (a tooltip when zoomed) */}
          <TermHintContext.Provider value={zoomed ? null : setHint}>
            {pinned ? (
              <HintTarget
                term="Pinned"
                help="This preview stays open. Click anywhere else, press Esc or middle-click the card again to close it."
              >
                <span className="absolute -top-3 -right-3 z-10 flex size-7 cursor-help items-center justify-center rounded-full bg-accent text-on-accent shadow-pop">
                  <Pin className="size-4" strokeWidth={2.5} />
                </span>
              </HintTarget>
            ) : null}
          </TermHintContext.Provider>
          {/* zoomed there is no text column: the Flip pill sits on the card's bottom right instead */}
          {turnable && zoomed ? (
            <FlipButton
              card={card}
              turned={otherSide}
              pinned={pinned}
              className="absolute right-2.5 bottom-2.5 z-10"
            />
          ) : null}
        </div>
      </div>
      {!zoomed ? (
        <TermHintContext.Provider value={setHint}>
          <div className="flex w-64 flex-col items-start gap-2">
            <div className="relative w-full">
              {/* no taller than the card: longer rules scroll (once pinned, when the panel takes the pointer) */}
              <div
                {...hit}
                className={clsx(panel, 'relative flex flex-col', pinned && 'pointer-events-auto')}
                style={{ maxHeight: `calc(${width} * ${CARD_RATIO})` }}
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-display text-[15px] leading-tight font-semibold text-fg">{faceName}</h3>
                  <ManaCost cost={face.manaCostLeftStr} size="sm" className="mt-0.5" />
                </div>
                {typeLine ? <p className="mt-1 text-xs text-fg-2">{typeLine}</p> : null}
                {rules.length ? (
                  // pb: a mana symbol hangs a pixel below its line, which would otherwise make short text scroll
                  <div className="mt-2.5 flex min-h-0 flex-col gap-1.5 overflow-y-auto overscroll-contain border-t border-line pt-2.5 pb-0.5 text-[12.5px] leading-snug text-fg">
                    {rules.map((rule, i) => (
                      <p key={i}>
                        <RichText text={rule} self={face.displayName || face.name} glossary />
                      </p>
                    ))}
                  </div>
                ) : null}
                {commander ? <CommanderSection info={commander} /> : null}
                <CardFacts card={face} permanent={permanent} />
              </div>
              {/* under the text, out of the flow so nothing above moves: the term's hint, then the Flip pill */}
              <div className="absolute inset-x-0 top-full z-10 mt-2 flex flex-col items-start gap-2">
                <AnimatePresence>
                  {hint ? (
                    <motion.div
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, transition: { duration: 0.08 } }}
                      transition={{ duration: 0.14, ease: [0.05, 0.7, 0.1, 1] }}
                      className={clsx(panel, 'w-full')}
                      data-inspector=""
                    >
                      <h4 className="font-display text-[14px] leading-tight font-semibold text-fg capitalize">
                        {hint.term}
                      </h4>
                      <p className="mt-1.5 text-[12.5px] leading-snug text-fg-2">
                        <RichText text={hint.help} />
                      </p>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
                {turnable ? <FlipButton card={card} turned={otherSide} pinned={pinned} /> : null}
              </div>
            </div>
          </div>
        </TermHintContext.Provider>
      ) : null}
    </>
  );
}

/**
 * Under the card text, by the card's side (on the card's bottom right while zoomed) of a card with another side:
 * flips the preview over to it and back (its key works too, also while the preview only follows the pointer; the
 * button itself takes clicks once the preview is pinned).
 */
function FlipButton({
  card,
  turned,
  pinned,
  className,
}: {
  card: CardView;
  turned: boolean;
  pinned: boolean;
  className?: string;
}) {
  const label = turned ? `Flip back to ${card.displayName || card.name}` : `Flip to ${otherFaceName(card)}`;
  const key = shortcutOf('flipPreview');
  const body = (
    <>
      <FlipHorizontal2 className="size-4" />
      Flip
      {key ? <KeyHint keyName={key} onGold="hover" /> : null}
    </>
  );
  const look = clsx(FLIP_PILL, className);
  if (!pinned)
    return (
      <span aria-hidden className={look}>
        {body}
      </span>
    );
  return (
    <Tooltip content={label}>
      <button
        type="button"
        aria-label={label}
        aria-pressed={turned}
        data-inspector=""
        onClick={() => useTable.getState().turnOver()}
        className={clsx(
          look,
          'group pointer-events-auto cursor-pointer transition-colors hover:bg-accent hover:text-on-accent focus-visible:outline-2 focus-visible:outline-accent',
        )}
      >
        {body}
      </button>
    </Tooltip>
  );
}

/**
 * A commander's section: the times it was cast from the command zone with the tax on its next cast, then (for a
 * Commander; an oathbreaker deals no commander damage) each player it has dealt combat damage to, as a bar toward
 * the 21 that loses them the game.
 */
function CommanderSection({ info }: { info: CommanderInfo }) {
  const tax = `{${info.casts * 2}}`;
  return (
    <section className="mt-2.5 border-t border-line pt-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-[11px] font-semibold tracking-wider text-accent uppercase">{info.title}</h4>
        <span className="flex items-center gap-1.5 text-fg-muted">
          {info.casts ? `Cast ${plural(info.casts, 'time')}` : 'Not cast yet'}
          <span aria-hidden>·</span>
          <Term
            title="Commander tax"
            help={`Casting it from the command zone costs {2} more for each time it was cast from there before. Its next cast costs ${tax} more.`}
          >
            Tax
          </Term>
          <ManaCost cost={tax} size="sm" />
        </span>
      </div>
      {info.title === 'Commander' ? (
        <>
          <p className="mt-2 text-fg-muted">
            <Term
              title="Commander damage"
              help={`A player dealt ${LETHAL_COMMANDER_DAMAGE} or more combat damage by the same commander over the game loses.`}
            >
              Combat damage
            </Term>
          </p>
          {info.damage.length ? (
            <ul className="mt-1.5 flex flex-col gap-1.5">
              {info.damage.map(({ player, amount }) => {
                const lethal = amount >= LETHAL_COMMANDER_DAMAGE;
                const close = !lethal && amount >= LETHAL_COMMANDER_DAMAGE - 6;
                return (
                  <li
                    key={player}
                    className="grid grid-cols-[minmax(0,5.5rem)_1fr_auto] items-center gap-2.5"
                  >
                    <Tooltip whenTruncated content={player}>
                      <span className="truncate text-fg-2">{player}</span>
                    </Tooltip>
                    <span className="h-1.5 overflow-hidden rounded-full bg-white/8">
                      <span
                        className={clsx(
                          'block h-full rounded-full',
                          lethal ? 'bg-danger' : close ? 'bg-warning' : 'bg-fg-2',
                        )}
                        style={{ width: `${Math.min(100, (amount / LETHAL_COMMANDER_DAMAGE) * 100)}%` }}
                      />
                    </span>
                    <span className="tabular text-right">
                      <span className={clsx('font-semibold', lethal ? 'text-danger' : 'text-fg')}>
                        {amount}
                      </span>
                      <span className="text-fg-muted">/{LETHAL_COMMANDER_DAMAGE}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-1 text-fg-muted/80 italic">None to any player yet.</p>
          )}
        </>
      ) : null}
    </section>
  );
}

function CardFacts({ card, permanent }: { card: CardView; permanent: Partial<PermanentView> }) {
  // label in the list, value shown, and the term + explanation for the hint panel
  // each label explains itself on hover (the dotted underline); `extra` sits to the right of the value: the counters
  // modifying it. A flag (Token, Copy) is a label with no value.
  const facts: { label: string; value: string; term: string; help: string; extra?: ReactNode }[] = [];
  const add = (label: string, value: string, term: string, help: string, extra?: ReactNode) =>
    facts.push({ label, value, term, help, extra });
  const flag = (label: string, help: string) => add(label, '', label, help);
  // loyalty and defense have rows of their own
  const counters = (card.counters ?? []).filter(
    (c) => c.count > 0 && c.name !== 'loyalty' && c.name !== 'defense',
  );
  const ptCounters = counters.filter((c) => PT_COUNTERS.includes(c.name));
  const otherCounters = counters.filter((c) => !ptCounters.includes(c));
  const pills = (list: typeof counters) =>
    list.length ? <CounterPills counters={list} max={Infinity} className="!flex-row flex-wrap" /> : undefined;
  if (showsPT(card)) {
    // as the board's badge shows it: damage marked comes off the toughness
    const shown = shownPT(card, permanent.damage ?? 0);
    const pt = `${shown.power}/${shown.toughness}`;
    add(
      'P/T',
      pt,
      'Power / Toughness',
      `Power is the combat damage it deals; toughness is how much damage destroys it. Currently ${pt}` +
        (shown.damaged
          ? `: toughness ${card.toughness} less ${permanent.damage} damage marked this turn.`
          : '.'),
    );
  }
  if (card.loyalty) add('Loyalty', card.loyalty, 'Loyalty', KEYWORDS.loyalty ?? '');
  if (card.defense)
    add('Defense', card.defense, 'Defense', 'A battle is defeated when its last defense counter is removed.');
  if (permanent.damage)
    add(
      'Damage',
      String(permanent.damage),
      'Damage',
      'Damage marked this turn. It wears off in the cleanup step.',
    );
  // a row of its own, as damage has: the +1/+1 and -1/-1 counters netted (+2/+2, −1/−1), then any others as pills;
  // the tooltip lists them all
  if (counters.length) {
    const net = ptCounters.reduce((sum, c) => sum + (c.name === '+1/+1' ? c.count : -c.count), 0);
    add(
      'Counters',
      net ? (net > 0 ? `+${net}/+${net}` : `−${-net}/−${-net}`) : '',
      'Counters',
      counters.map((c) => `${plural(c.count, `${c.name} counter`)}.`).join(' '),
      pills(otherCounters),
    );
  }
  if (permanent.nameController && permanent.nameOwner && permanent.nameController !== permanent.nameOwner)
    add(
      'Controller',
      `${permanent.nameController} (owner ${permanent.nameOwner})`,
      'Controller',
      'The controller uses it now; it returns to its owner if it leaves the battlefield.',
    );
  if (permanent.tapped) flag('Tapped', KEYWORDS.tapped ?? '');
  if (permanent.summoningSickness && (card.cardTypes ?? []).includes('CREATURE'))
    flag('Summoning sick', KEYWORDS['summoning sick'] ?? '');
  if (card.isToken) flag('Token', KEYWORDS.token ?? '');
  if (permanent.copy)
    flag('Copy', 'A copy of another object: it has the copied values, not its own printed ones.');
  if (!facts.length) return null;
  return (
    <div className="mt-2.5 border-t border-line pt-2.5">
      {facts.length ? (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
          {facts.map((fact, i) => (
            <div key={i} className="contents">
              <dt className="text-fg-muted">
                {fact.help ? (
                  <Term title={fact.term} help={fact.help}>
                    {fact.label}
                  </Term>
                ) : (
                  fact.label
                )}
              </dt>
              <dd className="tabular flex min-w-0 items-center gap-2 text-fg-2">
                {fact.value || null}
                {fact.extra}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}
