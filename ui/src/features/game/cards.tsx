/**
 * Card surfaces on the table. Every click sends the card's id (or its ability id) exactly as the old client did
 * (§3); everything else here is presentation.
 */
import clsx from 'clsx';
import {
  ArrowUpFromLine,
  Check,
  ChessRook,
  CircleDashed,
  Coins,
  Copy,
  Crosshair,
  Eye,
  Feather,
  Footprints,
  Hexagon,
  HeartPulse,
  Moon,
  Shield,
  ShieldAlert,
  Skull,
  Sparkles,
  Sword,
  Swords,
  Zap,
} from 'lucide-react';
import {
  memo,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import type { CardView, CounterView, PermanentView } from '@/bridge/types';
import { CardBack } from '@/components/mtg/CardBack';
import { CardImage } from '@/components/mtg/CardImage';
import { CARD_ROUNDED, CARD_SHAPE } from '@/components/mtg/cardGeometry';
import { COUNTERS, KEYWORDS } from '@/components/mtg/glossary';
import { Tooltip } from '@/components/ui/primitives';
import { HintTarget, ManaCost } from '@/components/mtg/RichText';
import { clickHandler, pinHandler, useInspectHover } from './cardInput';
import {
  ATTACHMENT_PEEK,
  ATTACK_STEP,
  footprintCss,
  HOVER_LIFT,
  STACK_STEP,
  mixedStack,
  shownMembers,
  TAG_OUT,
  TAGS_ALWAYS_FIT,
  tagRoom,
  tileSizeVars,
} from './layout';
import { colorOf, placedKeywords, type Keyword, type KeywordKey } from './keywords';
import { WUBRG, type ColorLetter } from '@/components/mtg/manaColors';
import { sentenceCase } from '@/lib/text';
import { isSick, PT_COUNTERS, showsPT, shownPT, type Marks, type PermanentGroup } from './model';

/* ------------------------------------------------------------------ shared */

/** Highlight → ring. Colour is never the only signal: selected gets a check, targets pulse, playable glows. */
function markClass(marks: Marks, extra?: { attacking?: boolean; blocking?: boolean }): string {
  const mark = marks.selected
    ? 'shadow-[var(--glow-selected)]'
    : marks.choosable
      ? 'animate-target-pulse'
      : marks.playable
        ? 'shadow-[var(--glow-playable)]'
        : null;
  const block = !extra?.attacking && extra?.blocking;
  const combat = extra?.attacking || extra?.blocking || marks.combat;
  if (!combat) return mark ?? 'shadow-card';
  if (!mark) return block ? 'shadow-[var(--glow-block)]' : 'shadow-[var(--glow-attack)]';
  // the combat border is drawn over the other mark, not instead of it (§6.1): an outline just outside its ring
  return clsx(mark, 'outline-2 outline-offset-2', block ? 'outline-mtg-u' : 'outline-danger');
}

function MarkBadges({ marks, inset }: { marks: Marks; inset?: boolean }) {
  // on a board tile the badge sits inside the card's corner (and keeps its size when zoomed); elsewhere on the corner
  const pos = inset ? 'board-overlay top-1 right-1 rounded-[5px]' : '-top-1.5 -right-1.5 rounded-full';
  const square = inset ? 'size-[18px]' : 'size-5';
  return marks.selected ? (
    <Tooltip title="Selected" content="Chosen for the current decision. Click again to unselect.">
      <span
        className={clsx(
          'absolute z-20 flex items-center justify-center bg-fg text-bg-0 shadow-pop',
          pos,
          square,
        )}
      >
        <Check className="size-3.5" strokeWidth={3} />
      </span>
    </Tooltip>
  ) : marks.choosable && inset ? (
    <Tooltip title="Valid target" content="Click to choose this for the current spell or ability.">
      <span
        className={clsx(
          'absolute z-20 flex items-center justify-center bg-target text-bg-0 shadow-pop',
          pos,
          square,
        )}
      >
        <Crosshair className="size-3.5" strokeWidth={2.5} />
      </span>
    </Tooltip>
  ) : marks.important > 0 ? (
    <Tooltip
      title="Special action"
      content={`${marks.important} special action${marks.important > 1 ? 's are' : ' is'} available for this card, such as morph or suspend.`}
    >
      <span
        className={clsx(
          'absolute z-20 flex items-center justify-center gap-0.5 bg-accent font-bold text-on-accent shadow-pop',
          pos,
          inset ? 'h-[18px] min-w-[18px] px-0.5 text-[12px]' : 'h-5 min-w-5 px-1 text-2xs',
        )}
      >
        <Sparkles className="size-3" />
        {marks.important > 1 ? marks.important : null}
      </span>
    </Tooltip>
  ) : null;
}

/* ------------------------------------------------------------- counters */

const COUNTER_STYLE: Record<string, string> = {
  '+1/+1': 'bg-success/90 text-bg-0',
  '-1/-1': 'bg-danger/90 text-bg-0',
  loyalty: 'bg-fg text-bg-0',
};

/** Compact counter chips: +1/+1 and -1/-1 read as a signed number, others as "count name". */
export function CounterPills({
  counters,
  className,
  max = 2,
  align = 'start',
  small = false,
}: {
  counters: CounterView[] | null | undefined;
  className?: string;
  /** a size down from the P/T badge (on a permanent, where they sit over it), each counter just its number */
  small?: boolean;
  /** which side the pills line up on (a permanent's are on its right, over its P/T) */
  align?: 'start' | 'end';
  /** tiles keep the art visible: up to `max + 1` pills show as-is, longer lists collapse to `max` + "+N more" */
  max?: number;
}) {
  const list = (counters ?? []).filter((c) => c.count > 0 && c.name !== 'loyalty' && c.name !== 'defense');
  if (!list.length) return null;
  const shown = list.length > max + 1 ? list.slice(0, max) : list;
  const rest = list.slice(shown.length);
  const label = (c: CounterView) =>
    c.name === '+1/+1'
      ? `+${c.count}/+${c.count}`
      : c.name === '-1/-1'
        ? `−${c.count}/−${c.count}`
        : // on a card just the number (the hover names it); written out in the Inspector
          small
          ? `${c.count}`
          : `${c.count} ${c.name}`;
  return (
    <div
      className={clsx(
        'flex min-w-0 flex-col gap-0.5',
        align === 'end' ? 'items-end' : 'items-start',
        className,
      )}
    >
      {shown.map((counter) => (
        <HintTarget
          key={counter.name}
          term={`${counter.name} counter${counter.count > 1 ? 's' : ''}`}
          help={`${counter.count} on this permanent. ${COUNTERS[counter.name] ?? ''}`}
        >
          <span
            className={clsx(
              'tabular max-w-full truncate rounded-[4px] font-bold shadow-[0_1px_4px_rgb(0_0_0/0.7)]',
              small ? 'px-1 text-[10.5px] leading-[15px]' : 'px-1.5 text-[12px] leading-[18px]',
              COUNTER_STYLE[counter.name] ?? 'bg-bg-0/85 text-fg ring-1 ring-line-strong',
            )}
          >
            {label(counter)}
          </span>
        </HintTarget>
      ))}
      {rest.length ? (
        <HintTarget term="More counters" help={rest.map((c) => `${c.count} ${c.name}`).join(', ')}>
          <span
            className={clsx(
              'rounded-[4px] bg-bg-0/90 font-semibold text-fg-2 shadow-[0_1px_4px_rgb(0_0_0/0.7)] ring-1 ring-line-strong',
              small ? 'px-1 text-[10.5px] leading-[15px]' : 'px-1.5 text-[12px] leading-[18px]',
            )}
          >
            +{rest.length} more
          </span>
        </HintTarget>
      ) : null}
    </div>
  );
}

/* --------------------------------------------------------------- stats */

function intOrNull(value: string | null | undefined): number | null {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/** P/T: raised = green, lowered or damaged = red (design brief §5), drawn by us so alt-art never hides it. */
function StatBadge({ card, damage = 0 }: { card: CardView; damage?: number }) {
  const types = card.cardTypes ?? [];
  if (showsPT(card)) {
    const power = intOrNull(card.power);
    const toughness = intOrNull(card.toughness);
    const basePower = card.originalPower?.baseValue;
    const baseToughness = card.originalToughness?.baseValue;
    const tone = (value: number | null, base: number | undefined) =>
      value == null || base == null || value === base
        ? 'text-fg'
        : value > base
          ? 'text-success'
          : 'text-danger';
    const changed =
      basePower != null && baseToughness != null && (power !== basePower || toughness !== baseToughness);
    const shown = shownPT(card, damage);
    const help = [
      `Power ${shown.power} / toughness ${shown.toughness}`,
      shown.damaged ? `toughness ${card.toughness} less ${damage} damage marked` : null,
      changed ? `printed ${basePower}/${baseToughness}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    // a two-digit P/T (14/14) packs tighter, so it stays a corner chip instead of spanning the card
    const long = `${shown.power}${shown.toughness}`.length > 3;
    return (
      <Tooltip title="Power / Toughness" content={help}>
        <span
          className={clsx(
            'tabular flex items-center rounded-[5px] bg-bg-0/90 leading-[18px] font-bold shadow-[0_1px_4px_rgb(0_0_0/0.7)] ring-1 ring-line-strong',
            long ? 'px-1 text-[11px] tracking-tight' : 'px-1.5 text-[12px]',
          )}
        >
          <span className={tone(power, basePower)}>{shown.power}</span>
          <span className={clsx('text-fg-muted', !long && 'px-px')}>/</span>
          <span className={shown.damaged ? 'text-danger' : tone(toughness, baseToughness)}>
            {shown.toughness}
          </span>
        </span>
      </Tooltip>
    );
  }
  if (types.includes('PLANESWALKER') && card.loyalty) {
    return (
      <Tooltip title="Loyalty" content={`${card.loyalty} loyalty. ${KEYWORDS.loyalty}`}>
        <span className="tabular flex h-[20px] min-w-[22px] items-center justify-center rounded-[5px] bg-fg px-1 text-[12px] font-bold text-bg-0 shadow-[0_1px_4px_rgb(0_0_0/0.7)]">
          {card.loyalty}
        </span>
      </Tooltip>
    );
  }
  if (types.includes('BATTLE') && card.defense) {
    return (
      <Tooltip title="Defense" content={`${card.defense} defense. ${COUNTERS.defense}`}>
        <span className="tabular flex h-[20px] min-w-[22px] items-center justify-center rounded-[5px] bg-mtg-r px-1 text-[12px] font-bold text-bg-0 shadow-[0_1px_4px_rgb(0_0_0/0.7)]">
          {card.defense}
        </span>
      </Tooltip>
    );
  }
  return null;
}

/* --------------------------------------------------------- battlefield */

export interface TileContext {
  gameId: string;
  marks: (id: string) => Marks;
  attacking: Set<string>;
  blocking: Set<string>;
  /** my side attacks upward; opponents' attackers step down */
  forward: 1 | -1;
}

/**
 * The image size hint for table cards. Table cards are at most ~200px wide, so this picks Scryfall's `normal`
 * (488px) even at 2× pixel density; a fixed hint means a resize never changes the card's props.
 */
const TILE_IMAGE_SIZES = '200px';

/** where a card on its side sits (`px` down from the top): centred in the height it has upright */
const centred = (px: number) => `calc((var(--th) - var(--tw)) / 2 + ${px}px)`;

/**
 * A battlefield permanent (or a stack of identical lands) with its attachments peeking out above it.
 * The full card turns 90° when tapped; P/T, counters and the highlight ring stay upright on its landscape
 * footprint so they remain readable.
 */
export const PermanentTile = memo(function PermanentTile({
  group,
  ctx,
  width,
}: {
  group: PermanentGroup;
  ctx: TileContext;
  /**
   * Card width in px. Left out on the battlefield, which fits the size (layout.ts) and sets it for all its cards
   * at once as CSS variables (tileSizeVars): resizing the table then restyles the cards without re-rendering them.
   */
  width?: number;
}) {
  const { top, members, attachments } = group;
  const tapped = top.tapped;
  // footprint: tapped cards lie on their side
  const fw = tapped ? 'var(--th)' : 'var(--tw)';
  const fh = tapped ? 'var(--tw)' : 'var(--th)';
  const peek = ATTACHMENT_PEEK;
  const attacking = ctx.attacking.has(top.id);
  const blocking = ctx.blocking.has(top.id);
  const shown = shownMembers(group);
  const depthMax = shown.length - 1;
  const mixed = mixedStack(group);
  const tappedCount = mixed ? members.filter((m) => m.tapped).length : 0;
  // a mixed stack's ×N on its front card counts the untapped copies; the tapped ones have their own
  const untappedCount = members.length - tappedCount;
  const base = attachments.length * peek;
  const size = footprintCss(group);
  // the front card's keyword tags stick out of its left edge (and, when many, the stack's right), into this room
  const room = tagRoom(group).left;
  const frontTop = top.tapped ? centred(base + depthMax * STACK_STEP) : base + depthMax * STACK_STEP;
  const frontTags = placedKeywords(top.rules).tags;

  return (
    <div
      className="relative shrink-0 transition-[width,height,translate] duration-[var(--dur-move)] ease-[var(--ease-standard)]"
      style={{
        ...(width != null ? tileSizeVars(width) : null),
        width: size.w,
        height: size.h,
        translate: attacking ? `0 ${-ctx.forward * ATTACK_STEP}px` : undefined,
      }}
    >
      {attachments.map((attachment, i) => (
        <PermanentFace
          key={attachment.id}
          card={attachment}
          ctx={ctx}
          footprint={[fw, fh]}
          rotated={tapped || attachment.tapped}
          style={{ top: tapped ? centred(i * peek) : i * peek, left: room, zIndex: i }}
        />
      ))}
      {shown
        .slice()
        .reverse()
        .map((member, i, list) => {
          const depth = list.length - 1 - i;
          // a tapped card lies on its side, centred where it stood upright (in a mixed stack, behind the upright ones)
          const lying = member.tapped;
          const firstLying = mixed && lying && shown[depth - 1] && !shown[depth - 1]!.tapped;
          return (
            <PermanentFace
              // by its place in the stack, not by card: the copies are identical, so tapping the front card turns
              // the back-most upright one where it stands, and the front stays put
              key={`place-${depth}`}
              card={member}
              ctx={ctx}
              footprint={lying ? ['var(--th)', 'var(--tw)'] : [fw, fh]}
              rotated={member.tapped}
              count={depth === 0 && untappedCount > 1 ? untappedCount : undefined}
              lyingCount={firstLying && tappedCount > 1 ? tappedCount : undefined}
              // the tapped copies behind a mixed stack's front card have its P/T, counters and damage (that's why
              // they stack): only their ×N shows on the end that sticks out
              bare={mixed && lying}
              attacking={depth === 0 && attacking}
              blocking={depth === 0 && blocking}
              // the cards behind peek out up and to the right, so the front card (with its ×N and P/T) sits on
              // the row's bottom line like a single card, however tall the stack
              style={{
                top: lying
                  ? centred(base + (depthMax - depth) * STACK_STEP)
                  : base + (depthMax - depth) * STACK_STEP,
                left: room + depth * STACK_STEP,
                zIndex: 10 + list.length - depth,
              }}
              // the front card, and the nearest tapped one (its end shows beside the front card)
              interactive={depth === 0 || !!firstLying}
              // its keyword tags, drawn after it, rise with it when hovered or focused
              className={depth === 0 ? 'peer/front' : undefined}
            />
          );
        })}
      {frontTags.length ? (
        // a tapped front card's tags lie over the cards behind it, under the front card itself
        <KeywordTags card={top} tags={frontTags} top={frontTop} layer={9 + shown.length} mixed={mixed} />
      ) : null}
    </div>
  );
});

function PermanentFace({
  card,
  ctx,
  footprint: [fw, fh],
  rotated,
  style,
  count,
  lyingCount,
  bare = false,
  attacking,
  blocking,
  interactive = true,
  className,
}: {
  card: PermanentView;
  ctx: TileContext;
  /** CSS lengths (from the --tw/--th card size variables) */
  footprint: [string, string];
  rotated: boolean;
  style?: CSSProperties;
  /** how many identical cards the stack holds (of a mixed stack, its untapped ones): bottom left */
  count?: number;
  /** how many tapped copies lie behind a mixed stack's front card: bottom right, on the end that sticks out */
  lyingCount?: number;
  /** no P/T, counters, damage, corner or status chips (a copy of the stack's front card, which shows them) */
  bare?: boolean;
  attacking?: boolean;
  blocking?: boolean;
  interactive?: boolean;
  className?: string;
}) {
  const marks = ctx.marks(card.id);
  const hover = useInspectHover(card);
  const sick = isSick(card);

  return (
    <button
      type="button"
      data-object-id={card.id}
      aria-label={`${card.displayName || card.name}${card.tapped ? ', tapped' : ''}${sick ? ', summoning sick' : ''}`}
      onClick={interactive ? clickHandler(ctx.gameId, card) : undefined}
      onAuxClick={interactive ? pinHandler(card) : undefined}
      // no name tooltip: the hover preview already shows the card
      onPointerEnter={hover.onPointerEnter}
      onPointerLeave={hover.onPointerLeave}
      tabIndex={interactive ? 0 : -1}
      className={clsx(
        'group absolute cursor-pointer overflow-hidden rounded-[5px] bg-bg-3 text-left transition-[width,height,box-shadow,opacity,filter,translate] duration-[var(--dur-move)] ease-[var(--ease-standard)] focus-visible:outline-none',
        markClass(marks, { attacking, blocking }),
        !card.phasedIn && 'opacity-40',
        interactive &&
          'hover:z-30 hover:-translate-y-(--hover-lift) hover:brightness-110 hover:duration-[var(--dur-base)] focus-visible:-translate-y-(--hover-lift)',
        className,
      )}
      style={{
        width: fw,
        height: fh,
        ['--fw' as string]: fw,
        ['--hover-lift' as string]: `${HOVER_LIFT}px`,
        ...style,
      }}
    >
      {/* the whole card turns when tapped, exactly like a real card; overlays stay upright on its footprint */}
      <span
        className="absolute top-1/2 left-1/2 transition-transform duration-[var(--dur-move)] ease-[var(--ease-standard)]"
        style={{
          width: 'var(--tw)',
          height: 'var(--th)',
          // a flipped Kamigawa flip card is the same printed card turned upside down (§10.4.3)
          transform: `translate(-50%, -50%) rotate(${(rotated ? 90 : 0) + (card.flipped ? 180 : 0)}deg)`,
        }}
      >
        {card.faceDown && (!card.imageFileName || card.imageFileName === 'Face Down') ? (
          <CardBack />
        ) : card.faceDown ? (
          // the server's helper art says which kind it is (Morph, Manifest, Cloak, Disguise, Foretell), as the
          // old client showed; the card back until it loads, or if there is none
          <CardImage
            card={card}
            version="normal"
            displayWidth={TILE_IMAGE_SIZES}
            className="size-full"
            borderless
            fallback={<CardBack />}
          />
        ) : (
          <CardImage
            card={card}
            version="normal"
            displayWidth={TILE_IMAGE_SIZES}
            className="size-full"
            borderless
          />
        )}
      </span>
      {/* a hasty creature in combat shows its combat role instead */}
      {sick && !attacking && !blocking ? <SickVeil /> : null}
      {/* the same thin light outline the large preview card has, drawn inside so highlight glows never hide it */}
      <span className="pointer-events-none absolute inset-0 rounded-[inherit] shadow-[inset_0_0_0_1px_var(--color-line-strong)]" />
      {/* the corner's chips turn with the card, as if printed on it: tapped, they run along its top */}
      {bare || !hasCorner(card) ? null : (
        <CardTurn
          turned={!!rotated}
          className="pointer-events-none z-20 transition-transform duration-[var(--dur-move)] ease-[var(--ease-standard)]"
        >
          <CornerChips
            card={card}
            // upright, the bottom left holds the ×N or the combat role: the corner's chips stop short of it
            clearBottom={!rotated && !!(count || attacking || blocking)}
          />
        </CardTurn>
      )}
      {/* one bottom strip: P/T on the right, the count and status chips on the left. Laid out from the right and
          wrapping upward: when the chips don't fit beside the P/T (a 10/10 on a small card), they rise to the line
          above it, on the left, instead of running under it; the P/T keeps its corner. (Wrapping upward turns the
          cross axis over: items-start is the bottom.) */}
      <span className="board-overlay pointer-events-none absolute inset-x-1 bottom-1 z-20 flex flex-row-reverse flex-wrap-reverse items-start gap-0.5 *:pointer-events-auto">
        {/* a tapped copy's ×N over its P/T: only that end of it shows beside the stack's front card */}
        {/* bottom up: P/T, then the counters other than +1/+1 and -1/-1 (those, and damage, are in the P/T itself;
            the Inspector spells them out) */}
        <span className="flex min-w-0 shrink-0 flex-col items-end gap-0.5">
          {lyingCount ? <CountChip count={lyingCount} tapped /> : null}
          {bare ? null : (
            <>
              <CounterPills
                counters={card.counters?.filter((c) => !PT_COUNTERS.includes(c.name))}
                align="end"
                small
                className="max-w-full"
              />
              <StatBadge card={card} damage={card.damage} />
            </>
          )}
        </span>
        <span className="mr-auto flex min-w-0">
          {bare ? null : <StatusIcons attacking={attacking} blocking={blocking} count={count} />}
        </span>
      </span>
      <MarkBadges marks={marks} inset />
    </button>
  );
}

/**
 * Summoning sickness covers the whole card: a cool night-blue veil that drains some colour, with a moon at its
 * centre. The card stays readable underneath; hovering the moon explains it.
 */
function SickVeil() {
  // the moon scales with the card's footprint width (--fw, set on the face)
  const moon = 'max(16px, calc(var(--fw) * 0.3))';
  return (
    <>
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-[inherit] bg-[linear-gradient(180deg,rgb(80_100_200/0.32)_0%,rgb(36_44_120/0.5)_55%,rgb(14_16_50/0.68)_100%)] backdrop-brightness-[.85] backdrop-saturate-[.3]"
      />
      <span className="absolute inset-0 flex items-center justify-center">
        <Tooltip title="Summoning sick" content={KEYWORDS['summoning sick'] ?? ''}>
          <span
            className="flex items-center justify-center rounded-full bg-[rgb(22_28_72/0.7)] text-[#eef1ff] shadow-[0_0_22px_4px_rgb(130_150_255/0.55),inset_0_0_0_1.5px_rgb(210_220_255/0.45)] backdrop-blur-[2px]"
            style={{ width: `calc(${moon} * 1.7)`, height: `calc(${moon} * 1.7)` }}
          >
            <Moon
              style={{ width: moon, height: moon }}
              strokeWidth={2.25}
              fill="currentColor"
              fillOpacity={0.45}
            />
          </span>
        </Tooltip>
      </span>
    </>
  );
}

/** same height, corner and colours as the P/T badge, so the bottom strip reads as one set */
/** a chip's icon turns back by --icon-turn: on a tapped card the chip turns with the card, its icon stays upright */
const ICON_TURN =
  '*:transition-[rotate] *:duration-[var(--dur-move)] *:ease-[var(--ease-standard)] *:[rotate:var(--icon-turn,0deg)]';
const chip = clsx(
  'flex size-[18px] items-center justify-center rounded-[5px] shadow-[0_1px_4px_rgb(0_0_0/0.7)] [&>svg]:size-3',
  ICON_TURN,
);
const quiet = clsx(chip, 'bg-bg-0/90 text-fg ring-1 ring-line-strong');

/** our own keyword icons, drawn like the lucide ones beside them: 24-unit outlines in the text colour */
function LineIcon({ children, strokeWidth = 2 }: { children: ReactNode; strokeWidth?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

/** an ankh, as the old client marks indestructible (lucide has none) */
const Ankh = () => (
  <LineIcon>
    <path d="M12 11C9.6 9 8.5 7 8.5 5.2a3.5 3.5 0 0 1 7 0c0 1.8-1.1 3.8-3.5 5.8Z" />
    <path d="M5.5 12h13" />
    <path d="M12 11v11" />
  </LineIcon>
);

/** menace: a jack-o'-lantern's scowl, slanted eyes over a jagged grin */
const ScaryFace = () => (
  <LineIcon>
    <path d="M3 5.5c.6 3.6 3 5.8 8 5.5-2.6-1.8-5.2-3.4-8-5.5Z" fill="currentColor" strokeWidth={1} />
    <path d="M21 5.5c-.6 3.6-3 5.8-8 5.5 2.6-1.8 5.2-3.4 8-5.5Z" fill="currentColor" strokeWidth={1} />
    <path d="M2.5 13.5l2.5 3 2.5-2 2.5 3 2-2.5 2 2.5 2.5-3 2.5 2 2.5-3M4.5 16c2 4.5 13 4.5 15 0" />
  </LineIcon>
);

const KEYWORD_ICONS: Record<KeywordKey, ReactNode> = {
  flying: <Feather />,
  menace: <ScaryFace />,
  trample: <Footprints />,
  reach: <ArrowUpFromLine />,
  'first strike': <Sword />,
  'double strike': <Swords />,
  deathtouch: <Skull />,
  lifelink: <HeartPulse />,
  vigilance: <Eye />,
  defender: <ChessRook />,
  hexproof: <Hexagon />,
  ward: <ShieldAlert />,
  protection: <Shield />,
  indestructible: <Ankh />,
};

/** a keyword as a tag or chip shows it (its title is also its React key) */
interface KeywordItem {
  title: string;
  help: string;
  icon: ReactNode;
}

function keywordItem(k: Keyword): KeywordItem {
  const wardCost = k.key === 'ward' ? /^\{(\d+)\}$/.exec(k.detail ?? '')?.[1] : undefined;
  return {
    title: k.text,
    help: KEYWORDS[k.key] ?? '',
    icon: wardCost ? <WardIcon cost={wardCost} /> : KEYWORD_ICONS[k.key],
  };
}

const manaFill = (c: ColorLetter) => ({ fill: `var(--color-mtg-${c.toLowerCase()})` });
/** the outlines of lucide's Shield and Hexagon, to fill */
const SHIELD =
  'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z';
const HEXAGON =
  'M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z';

/** the i-th of n equal wedges from the icon's middle, clockwise from the top */
function wedge(i: number, n: number): string {
  const point = (k: number) => {
    const angle = (k / n) * 2 * Math.PI - Math.PI / 2;
    return `${(12 + 14 * Math.cos(angle)).toFixed(2)} ${(12 + 14 * Math.sin(angle)).toFixed(2)}`;
  };
  return `M12 12L${point(i)}A14 14 0 0 1 ${point(i + 1)}Z`;
}

/** hexproof or protection from colours: its outline filled with a wedge of each colour (one colour fills it) */
function WedgeIcon({ shape, colors }: { shape: string; colors: readonly ColorLetter[] }) {
  const clip = `wedge-${useId().replace(/[^\w-]/g, '')}`;
  return (
    <LineIcon strokeWidth={1.6}>
      <clipPath id={clip}>
        <path d={shape} />
      </clipPath>
      <g clipPath={`url(#${clip})`} stroke="none">
        {colors.length === 1 ? (
          <rect width="24" height="24" style={manaFill(colors[0]!)} />
        ) : (
          colors.map((c, i) => <path key={c} d={wedge(i, colors.length)} style={manaFill(c)} />)
        )}
      </g>
      <path d={shape} />
    </LineIcon>
  );
}

const andList = new Intl.ListFormat('en', { type: 'conjunction' });

/** all of a card's hexproof, or all its protection, as one chip: its outline in wedges of the colours it is from */
function mergedItem(key: 'hexproof' | 'protection', all: readonly Keyword[]): KeywordItem {
  // "Protection from Demons and Dragons"; plain hexproof beside hexproof from a colour says both
  const title = all.every((k) => k.detail)
    ? `${sentenceCase(key)} from ${andList.format(all.map((k) => (colorOf(k.detail) ? k.detail!.toLowerCase() : k.detail!)))}`
    : andList.format(all.map((k) => k.text));
  const colors = WUBRG.filter((c) => all.some((k) => colorOf(k.detail) === c));
  const icon = colors.length ? (
    <WedgeIcon shape={key === 'hexproof' ? HEXAGON : SHIELD} colors={colors} />
  ) : (
    KEYWORD_ICONS[key]
  );
  return { title, help: KEYWORDS[key] ?? '', icon };
}

/**
 * The corner's chips, in keywordsOf's order: all of a card's hexproof as one chip and all its protection another
 * (from Demons and from Dragons, one shield), then each ward with its cost.
 */
function cornerItems(corner: readonly Keyword[]): KeywordItem[] {
  const items: KeywordItem[] = [];
  for (const key of ['hexproof', 'protection'] as const) {
    const all = corner.filter((k) => k.key === key);
    if (all.length)
      items.push(all.length === 1 && !colorOf(all[0]!.detail) ? keywordItem(all[0]!) : mergedItem(key, all));
  }
  items.push(...corner.filter((k) => k.key === 'ward').map(keywordItem));
  return items;
}

/** placedKeywords hands back the same arrays for the same rules: their items are built once */
const itemCache = new WeakMap<readonly Keyword[], KeywordItem[]>();
function itemsOf(keywords: readonly Keyword[], build: (keywords: readonly Keyword[]) => KeywordItem[]) {
  let items = itemCache.get(keywords);
  if (!items) itemCache.set(keywords, (items = build(keywords)));
  return items;
}

/** a chip on the card itself: the corner's, and the rare tags that fit nowhere outside */
function KeywordChip({ item }: { item: KeywordItem }) {
  return (
    <Tooltip title={item.title} content={item.help}>
      <span className={quiet}>{item.icon}</span>
    </Tooltip>
  );
}

/** what kind of object a permanent is, beyond its card: marks under the corner's keyword chips (CornerChips) */
const KIND_MARKS: {
  key: string;
  title: string;
  content: string;
  icon: ReactNode;
  on: (c: PermanentView) => boolean;
}[] = [
  {
    key: 'copy',
    title: 'Copy',
    content: 'A copy of another object: it has the copied values, not its own printed ones.',
    icon: <Copy />,
    on: (c) => c.copy,
  },
  {
    key: 'facedown',
    title: 'Face down',
    content:
      "A face-down 2/2 with no name, text or types. Its controller can look at it; it's turned face up by a special action or effect.",
    icon: <Sparkles />,
    on: (c) => c.faceDown,
  },
  {
    key: 'phased',
    title: 'Phased out',
    content: "Treated as though it doesn't exist until its controller's next untap step.",
    icon: <CircleDashed />,
    on: (c) => !c.phasedIn,
  },
];

/** whether chips stand down the card's top left corner (CornerChips) */
const hasCorner = (card: PermanentView) =>
  card.isToken || KIND_MARKS.some((m) => m.on(card)) || placedKeywords(card.rules).corner.length > 0;
/** a chip or tag (18px) and its gap, in the overlay's lengths */
const CHIP_STEP = 20;

/**
 * The card's top left corner, down the left edge: a token's mark, then what keeps it from being targeted (hexproof,
 * protection, ward with its cost), then what kind of object it is (copy, face down, phased out). The copies behind
 * a stack's front card show none: the front card shows them.
 */
function CornerChips({ card, clearBottom }: { card: PermanentView; clearBottom: boolean }) {
  const corner = itemsOf(placedKeywords(card.rules).corner, cornerItems);
  return (
    // more than fit down the card wrap into a second column
    <span
      className="board-overlay pointer-events-auto absolute top-1 left-1 flex flex-col flex-wrap gap-0.5"
      style={{
        maxHeight: `calc(var(--th) / var(--overlay-zoom, 1) - ${clearBottom ? 8 + CHIP_STEP : 8}px)`,
      }}
    >
      {card.isToken ? (
        <Tooltip title="Token" content={KEYWORDS.token ?? ''}>
          <span className={quiet}>
            <Coins />
          </span>
        </Tooltip>
      ) : null}
      {corner.map((item) => (
        <KeywordChip key={item.title} item={item} />
      ))}
      {KIND_MARKS.filter((m) => m.on(card)).map((m) => (
        <Tooltip key={m.key} title={m.title} content={m.content}>
          <span className={quiet}>{m.icon}</span>
        </Tooltip>
      ))}
    </span>
  );
}

/** how many tags fit down the left of a card at this place (the board's card size variables), all of them if few */
function useTagsDown(ref: RefObject<HTMLElement | null>, count: number): number {
  const [fit, setFit] = useState(Infinity);
  useLayoutEffect(() => {
    const tile = ref.current?.parentElement;
    // a few always fit, on the smallest card
    if (!tile || count <= TAGS_ALWAYS_FIT) return setFit(Infinity);
    const read = () => {
      const style = getComputedStyle(tile);
      // down an upright card, or along a tapped one: either way a card's height
      const height = parseFloat(style.getPropertyValue('--th'));
      const zoom = parseFloat(style.getPropertyValue('--overlay-zoom')) || 1;
      // 8px spare at the card's top and bottom corners
      if (height) setFit(Math.max(1, Math.floor((height - 8) / (CHIP_STEP * zoom))));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(tile);
    return () => observer.disconnect();
  }, [ref, count]);
  return fit;
}

/** ward {N}: its cost inside the shield, so the chip is as wide as the others */
function WardIcon({ cost }: { cost: string }) {
  return (
    <span className="relative flex size-3.5 shrink-0 items-center justify-center">
      <Shield className="absolute inset-0 size-full" />
      <span className="relative text-[7px] leading-none font-bold tabular-nums">{cost}</span>
    </span>
  );
}

/** the tags rise with the front card (the peer/front face drawn just before them) when it is hovered or focused */
const RISE =
  'transition-[translate] duration-[var(--dur-base)] ease-[var(--ease-standard)] peer-hover/front:-translate-y-[4px] peer-focus-visible/front:-translate-y-[4px]';

/**
 * The front card's tags, sticking out from behind it like file tabs: the evergreen keywords it has now (keywordsOf
 * reads them from the permanent's current rules, so gained and lost abilities show as they happen). Down its left
 * edge; when more than fit there, the rest down the stack's right edge; in the very rare case of more still, chips
 * down the card's own left edge. A tapped card's stick out of its top edge, then its bottom edge, into the room its
 * upright height leaves above and below it. Sized as the P/T badge (.board-overlay: their 100% size zoomed in,
 * shrinking with the cards zoomed out), all the same width. The tile keeps room beside an upright card for them
 * (tagRoom).
 */
function KeywordTags({
  card,
  tags,
  top,
  layer,
  mixed,
}: {
  card: PermanentView;
  /** its tags (placedKeywords) */
  tags: readonly Keyword[];
  top: number | string;
  /** just under the front card, over the cards behind it */
  layer: number;
  /** a mixed stack: its tapped copies lie past the front card's right edge */
  mixed: boolean;
}) {
  const items = itemsOf(tags, (list) => list.map(keywordItem));
  const ref = useRef<HTMLDivElement>(null);
  const down = useTagsDown(ref, items.length);
  const lying = card.tapped;
  // upright, they rise with the card when it's hovered (a tapped card's frame rises as a whole: TurnedFrame)
  const rise = !lying && RISE;
  const tag = (side: 'left' | 'right') => (item: (typeof items)[number]) => (
    <Tooltip key={item.title} title={item.title} content={item.help}>
      <span
        className={clsx(
          'flex h-[18px] w-[20px] items-center justify-center bg-bg-0/90 text-fg shadow-[0_1px_4px_rgb(0_0_0/0.7)] ring-1 ring-line-strong [&>svg]:size-3',
          ICON_TURN,
          // 4px of it tucked behind the card, the icon centred in the rest, out in the tile's room
          side === 'left' ? 'rounded-l-[5px] pr-[4px]' : 'rounded-r-[5px] pl-[4px]',
        )}
      >
        {item.icon}
      </span>
    </Tooltip>
  );
  const px = (v: number | string) => (typeof v === 'number' ? `${v}px` : v);
  // upright, in the tile, the card standing past the tags' room; tapped, in the card's own frame (turned with it)
  const start = lying ? 0 : top;
  const room = lying ? 0 : TAG_OUT;
  // 4px of each tag tucked behind the card, in the overlay's lengths, so it hugs the card at any zoom
  const tucked = `calc(100% - ${room}px - 4px * var(--overlay-zoom, 1))`;
  const left = items.slice(0, down);
  const right = items.slice(down, down * 2);
  const inside = items.slice(down * 2);
  // the rest stand beside the corner chips (CornerChips), in the overlay's lengths
  const beside = hasCorner(card) ? CHIP_STEP : 0;
  // positioned outside the overlay's zoom, so their place follows the card; the tags inside keep the badges' size
  const sides = (
    <>
      <div
        ref={ref}
        className={clsx('pointer-events-auto absolute', !lying && 'z-[5]', rise)}
        style={{ top: start, right: tucked }}
      >
        <div className="board-overlay mt-1 flex flex-col items-end gap-0.5">{left.map(tag('left'))}</div>
      </div>
      {right.length ? (
        // a mixed stack's stand on its front card's right edge, over the tapped copies lying past it
        <div
          className={clsx('pointer-events-auto absolute', !lying && !mixed && 'z-[5]', rise)}
          style={{
            top: start,
            ...(mixed
              ? { zIndex: layer, left: `calc(${TAG_OUT}px + var(--tw) - 4px * var(--overlay-zoom, 1))` }
              : { left: tucked }),
          }}
        >
          <div className="board-overlay mt-1 flex flex-col items-start gap-0.5">
            {right.map(tag('right'))}
          </div>
        </div>
      ) : null}
    </>
  );
  const chips = inside.length ? (
    // more than fit on both sides: chips down the card's own left edge (beside its corner chips, clear of the P/T at
    // the bottom right), wrapping into another column if need be
    <div
      className={clsx('pointer-events-auto absolute', !lying && 'z-[30]', rise)}
      style={{
        top: `calc(${px(start)} + 4px * var(--overlay-zoom, 1))`,
        left: `calc(${room}px + ${4 + beside}px * var(--overlay-zoom, 1))`,
      }}
    >
      <div
        className="board-overlay flex flex-col flex-wrap items-start gap-0.5"
        // down to the card's bottom (the P/T is on the right), in the overlay's own lengths
        style={{ maxHeight: 'calc(var(--th) / var(--overlay-zoom, 1) - 8px)' }}
      >
        {inside.map((item) => (
          <KeywordChip key={item.title} item={item} />
        ))}
      </div>
    </div>
  ) : null;
  if (!lying) {
    return (
      <>
        {sides}
        {chips}
      </>
    );
  }
  // a tapped card's tags turn with it, as if printed on it: its left edge's run along its top, its right edge's along
  // its bottom (under the front card, over the ones behind; the chips inside over the front card)
  return (
    <>
      <TurnedFrame top={top} zIndex={layer}>
        {sides}
      </TurnedFrame>
      {chips ? (
        <TurnedFrame top={top} zIndex={30}>
          {chips}
        </TurnedFrame>
      ) : null}
    </>
  );
}

/**
 * A tapped front card's own frame (upright size), turned a quarter like the card and centred on it, so what is drawn
 * in it sits where it would on the upright card and turns with it. Clicks pass through to the cards.
 */
function TurnedFrame({
  top,
  zIndex,
  children,
}: {
  top: number | string;
  zIndex: number;
  children: ReactNode;
}) {
  return (
    <div
      className={clsx('pointer-events-none absolute left-0', RISE)}
      style={{ top, zIndex, width: 'var(--th)', height: 'var(--tw)' }}
    >
      <CardTurn turned>{children}</CardTurn>
    </div>
  );
}

/**
 * A card's own frame (its upright size), centred on it and turned a quarter with it when tapped, so what is drawn in
 * it sits where it would on the upright card and turns with it; the icons in it stay upright (ICON_TURN).
 */
function CardTurn({
  turned,
  className,
  children,
}: {
  turned: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={clsx('absolute top-1/2 left-1/2', className)}
      style={{
        width: 'var(--tw)',
        height: 'var(--th)',
        transform: `translate(-50%, -50%) rotate(${turned ? 90 : 0}deg)`,
        ['--icon-turn' as string]: turned ? '-90deg' : '0deg',
      }}
    >
      {children}
    </span>
  );
}

/** a creature's combat role, as a chip */
const ATTACKING = {
  title: 'Attacking',
  content: 'Declared as an attacker this combat.',
  tone: 'bg-danger text-bg-0',
  icon: <Swords strokeWidth={2.5} />,
};
const BLOCKING = {
  title: 'Blocking',
  content: 'Blocking an attacking creature this combat.',
  tone: 'bg-mtg-u text-bg-0',
  icon: <Shield strokeWidth={2.5} />,
};

/**
 * Bottom-left status chips on a permanent: how many are stacked, then its combat role (what kind of object it is
 * stands in the top left corner: CornerChips). Each has its own icon and tooltip so colour is never the only signal.
 */
function StatusIcons({
  attacking,
  blocking,
  count,
}: {
  attacking?: boolean;
  blocking?: boolean;
  count?: number;
}) {
  const role = attacking ? ATTACKING : blocking ? BLOCKING : null;
  if (!count && !role) return <span />;
  return (
    <span className="flex min-w-0 flex-wrap-reverse gap-0.5">
      {count ? <CountChip count={count} /> : null}
      {role ? (
        <Tooltip title={role.title} content={role.content}>
          <span className={clsx(chip, role.tone)}>{role.icon}</span>
        </Tooltip>
      ) : null}
    </span>
  );
}

/** how many identical cards a stack holds (of a mixed stack: its untapped or its tapped copies) */
function CountChip({ count, tapped }: { count: number; tapped?: boolean }) {
  return (
    <Tooltip
      title={tapped ? `${count} tapped` : `${count} copies`}
      content="Identical cards, shown as one stack to save space. Tapped copies lie on their side in the stack."
    >
      <span className="tabular flex h-[18px] items-center rounded-[5px] bg-bg-0/90 px-1.5 text-[12px] leading-[18px] font-bold text-fg shadow-[0_1px_4px_rgb(0_0_0/0.7)] ring-1 ring-line-strong">
        ×{count}
      </span>
    </Tooltip>
  );
}

/* ----------------------------------------------------------------- hand */

/**
 * A card in hand. Position/rotation/hover motion is owned by the Hand (it needs to move neighbours too). Its preview
 * stands over the card itself; a click plays it without pinning the preview.
 */
export const HandCard = memo(function HandCard({
  gameId,
  card,
  marks,
  width,
  onHover,
}: {
  gameId: string;
  card: CardView;
  marks: Marks;
  width: number;
  onHover?: (hovered: boolean) => void;
}) {
  const self = useRef<HTMLButtonElement>(null);
  const hover = useInspectHover(card, self);
  return (
    <button
      ref={self}
      type="button"
      data-object-id={card.id}
      aria-label={card.displayName || card.name}
      onClick={clickHandler(gameId, card)}
      onAuxClick={(e) => pinHandler(card, self)(e)}
      onPointerEnter={() => {
        hover.onPointerEnter();
        onHover?.(true);
      }}
      onPointerLeave={() => {
        hover.onPointerLeave();
        onHover?.(false);
      }}
      onFocus={() => onHover?.(true)}
      onBlur={() => onHover?.(false)}
      className={clsx('relative block shrink-0 cursor-pointer focus-visible:outline-none', CARD_SHAPE)}
      style={{ width }}
    >
      <CardImage
        card={card}
        version="normal"
        displayWidth={width * 1.15}
        className={clsx(
          'size-full transition-shadow duration-[var(--dur-base)] ease-[var(--ease-standard)]',
          CARD_ROUNDED,
          markClass(marks),
        )}
      />
      <MarkBadges marks={marks} />
    </button>
  );
});

/* ---------------------------------------------------------------- stack */

export function StackItem({
  gameId,
  card,
  marks,
  index,
}: {
  gameId: string;
  card: CardView;
  marks: Marks;
  index: number;
}) {
  const hover = useInspectHover(card);
  const isAbility = card.isAbility || card.mageObjectType?.startsWith('ABILITY');
  const rule = isAbility ? (card.rules ?? [])[0] : null;
  const top = index === 0;
  const targets = (card.targets ?? []).length;
  return (
    <button
      type="button"
      data-object-id={card.id}
      onClick={clickHandler(gameId, card)}
      onAuxClick={pinHandler(card)}
      onPointerEnter={hover.onPointerEnter}
      onPointerLeave={hover.onPointerLeave}
      className={clsx(
        'group relative flex w-full cursor-pointer items-center rounded-md text-left transition-[background-color,box-shadow] duration-[var(--dur-base)] hover:bg-bg-3',
        // the top of the stack (what resolves next) gets a full row; everything under it is compact
        top ? 'gap-2.5 bg-bg-3 p-1.5 pr-2.5' : 'gap-2 bg-bg-2 p-1 pr-2',
        marks.selected || marks.choosable || marks.playable ? markClass(marks) : 'hairline',
      )}
    >
      <span className={clsx('relative shrink-0', top ? 'h-10 w-14' : 'h-7 w-10')}>
        <CardImage card={card} version="art_crop" className="size-full rounded-[4px]" />
        {isAbility ? (
          <Tooltip content="Ability">
            <span className="absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full bg-bg-0 text-accent ring-1 ring-line-strong [&>svg]:size-2.5">
              <Zap strokeWidth={2.5} />
            </span>
          </Tooltip>
        ) : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className={clsx('truncate font-medium text-fg', top ? 'text-[13px]' : 'text-xs')}>
            {card.displayName || card.name}
          </span>
          {!isAbility ? <ManaCost cost={card.manaCostLeftStr} size="sm" /> : null}
        </span>
        {top ? (
          <span className="block truncate text-2xs text-fg-muted">
            {isAbility
              ? rule
                ? stripTags(rule).replaceAll('{this}', card.displayName || card.name)
                : 'Ability'
              : spellKind(card)}
            {targets ? ` · ${targets} target${targets > 1 ? 's' : ''}` : ''}
          </span>
        ) : null}
      </span>
      {top ? (
        <span className="text-2xs font-medium tracking-wide text-accent uppercase">Top</span>
      ) : targets ? (
        <Tooltip content={`${targets} target${targets > 1 ? 's' : ''}`}>
          <span className="tabular flex shrink-0 items-center gap-0.5 text-2xs text-fg-muted [&>svg]:size-3">
            <Crosshair />
            {targets}
          </span>
        </Tooltip>
      ) : null}
      <MarkBadges marks={marks} />
    </button>
  );
}

function stripTags(text: string): string {
  return text.replace(/<[^>]*>/g, '');
}

function spellKind(card: CardView): string {
  const types = (card.cardTypes ?? []).map((t) => t.charAt(0) + t.slice(1).toLowerCase());
  return types.join(' ') || 'Spell';
}

/* ------------------------------------------------- zone windows / dialogs */

/** A full card in a window or dialog (graveyard, revealed, target cards, piles). */
export function ZoneCard({
  gameId,
  card,
  marks,
  width = 120,
  onContextMenu,
  children,
}: {
  gameId: string | null;
  card: CardView;
  marks: Marks;
  width?: number;
  onContextMenu?: (event: MouseEvent) => void;
  children?: ReactNode;
}) {
  const hover = useInspectHover(card);
  return (
    <button
      type="button"
      data-object-id={card.id}
      onClick={gameId ? clickHandler(gameId, card) : undefined}
      onAuxClick={pinHandler(card)}
      // a card's own menu (trigger order)
      onContextMenu={onContextMenu}
      onPointerEnter={hover.onPointerEnter}
      onPointerLeave={hover.onPointerLeave}
      className={clsx(
        'group relative shrink-0 cursor-pointer transition-transform duration-[var(--dur-base)] ease-[var(--ease-standard)] hover:-translate-y-1 focus-visible:outline-none',
        CARD_SHAPE,
      )}
      style={{ width }}
    >
      <CardImage
        card={card}
        version="normal"
        displayWidth={width}
        lazy
        className={clsx('size-full', CARD_ROUNDED, markClass(marks))}
      />
      <MarkBadges marks={marks} />
      {children}
    </button>
  );
}
