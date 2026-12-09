/**
 * Card surfaces on the table. Every click sends the card's id (or its ability id) exactly as the old client did
 * (§3); everything else here is presentation.
 */
import clsx from 'clsx';
import {
  Check,
  CircleDashed,
  Coins,
  Copy,
  Crosshair,
  Moon,
  Shield,
  Sparkles,
  Swords,
  Zap,
} from 'lucide-react';
import { memo, useRef, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from 'react';
import type { CardView, CounterView, PermanentView } from '@/bridge/types';
import { CardBack } from '@/components/mtg/CardBack';
import { CardImage } from '@/components/mtg/CardImage';
import { CARD_ROUNDED, CARD_SHAPE } from '@/components/mtg/cardGeometry';
import { useDelayedHover } from '@/components/mtg/CardLink';
import { COUNTERS, KEYWORDS } from '@/components/mtg/glossary';
import { Tooltip } from '@/components/ui/primitives';
import { HintTarget, ManaCost } from '@/components/mtg/RichText';
import { clickIdOf, sendUUID } from './actions';
import {
  ATTACHMENT_PEEK,
  ATTACK_STEP,
  footprintCss,
  HOVER_LIFT,
  STACK_STEP,
  stackDepth,
  tileSizeVars,
} from './layout';
import { showsPT, type Marks, type PermanentGroup } from './model';
import { useTable } from './table-store';

/* ------------------------------------------------------------------ shared */

export const TILE_WIDTH = { sm: 76, md: 92, lg: 112 } as const;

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

/**
 * Hover-to-inspect with the user's delay (Arena/MTGO default 300 ms). `anchor` is the element the preview stands
 * over (a card raised from your hand); without one it goes beside the pointer.
 */
export function useInspectHover(card: CardView | null, anchor?: RefObject<Element | null>) {
  return useDelayedHover<CardView>(
    () => card,
    (shown) => useTable.getState().inspect(shown, { anchor: anchor?.current }),
    (shown) => useTable.getState().release(shown),
  );
}

/** A click sends the card to the server, exactly as it always did. */
export function clickHandler(gameId: string, card: CardView | null) {
  return (event: MouseEvent) => {
    if (!card || event.button !== 0) return;
    sendUUID(gameId, clickIdOf(card));
  };
}

/**
 * Right-click pins the card's preview open (where it stands, or above `anchor`), and right-clicking the same card
 * again closes it. A left click is left to the game: it never pins, so no preview stands over the next land or
 * creature you are about to click.
 */
export function pinHandler(card: CardView | null, anchor?: RefObject<Element | null>) {
  return (event: MouseEvent) => {
    if (!card) return;
    event.preventDefault();
    const table = useTable.getState();
    if (table.pinned && table.inspected?.card.id === card.id) table.unpin();
    else table.pin(card, { anchor: anchor?.current });
  };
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
}: {
  counters: CounterView[] | null | undefined;
  className?: string;
  /** tiles keep the art visible: up to `max + 1` pills show as-is, longer lists collapse to `max` + "+N more" */
  max?: number;
}) {
  const list = (counters ?? []).filter((c) => c.count > 0 && c.name !== 'loyalty' && c.name !== 'defense');
  if (!list.length) return null;
  const shown = list.length > max + 1 ? list.slice(0, max) : list;
  const rest = list.slice(shown.length);
  const label = (c: CounterView) =>
    c.name === '+1/+1' ? `+${c.count}` : c.name === '-1/-1' ? `−${c.count}` : `${c.count} ${c.name}`;
  return (
    <div className={clsx('flex min-w-0 flex-col items-start gap-0.5', className)}>
      {shown.map((counter) => (
        <HintTarget
          key={counter.name}
          term={`${counter.name} counter${counter.count > 1 ? 's' : ''}`}
          help={`${counter.count} on this permanent. ${COUNTERS[counter.name] ?? ''}`}
        >
          <span
            className={clsx(
              'tabular max-w-full truncate rounded-[5px] px-1.5 text-[12px] leading-[18px] font-bold shadow-[0_1px_4px_rgb(0_0_0/0.7)]',
              COUNTER_STYLE[counter.name] ?? 'bg-bg-0/85 text-fg ring-1 ring-line-strong',
            )}
          >
            {label(counter)}
          </span>
        </HintTarget>
      ))}
      {rest.length ? (
        <HintTarget term="More counters" help={rest.map((c) => `${c.count} ${c.name}`).join(', ')}>
          <span className="rounded-[5px] bg-bg-0/90 px-1.5 text-[12px] leading-[18px] font-semibold text-fg-2 shadow-[0_1px_4px_rgb(0_0_0/0.7)] ring-1 ring-line-strong">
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
    const help = [
      `Power ${card.power} / toughness ${card.toughness}`,
      changed ? `printed ${basePower}/${baseToughness}` : null,
      damage > 0 ? `${damage} damage marked` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <Tooltip title="Power / Toughness" content={help}>
        <span className="tabular flex items-center rounded-[5px] bg-bg-0/90 px-1.5 text-[12px] leading-[18px] font-bold shadow-[0_1px_4px_rgb(0_0_0/0.7)] ring-1 ring-line-strong">
          <span className={tone(power, basePower)}>{card.power}</span>
          <span className="px-px text-fg-muted">/</span>
          <span className={damage > 0 ? 'text-danger' : tone(toughness, baseToughness)}>
            {damage > 0 && toughness != null ? toughness - damage : card.toughness}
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
  const depthMax = stackDepth(group);
  const base = attachments.length * peek;
  const size = footprintCss(group);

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
          style={{ top: i * peek, left: 0, zIndex: i }}
        />
      ))}
      {members
        .slice(0, depthMax + 1)
        .reverse()
        .map((member, i, list) => {
          const depth = list.length - 1 - i;
          return (
            <PermanentFace
              key={member.id}
              card={member}
              ctx={ctx}
              footprint={[fw, fh]}
              rotated={member.tapped}
              count={depth === 0 && members.length > 1 ? members.length : undefined}
              attacking={depth === 0 && attacking}
              blocking={depth === 0 && blocking}
              // the cards behind peek out up and to the right, so the front card (with its ×N and P/T) sits on
              // the row's bottom line like a single card, however tall the stack
              style={{
                top: base + (depthMax - depth) * STACK_STEP,
                left: depth * STACK_STEP,
                zIndex: 10 + list.length - depth,
              }}
              interactive={depth === 0}
            />
          );
        })}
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
  attacking,
  blocking,
  interactive = true,
}: {
  card: PermanentView;
  ctx: TileContext;
  /** CSS lengths (from the --tw/--th card size variables) */
  footprint: [string, string];
  rotated: boolean;
  style?: CSSProperties;
  count?: number;
  attacking?: boolean;
  blocking?: boolean;
  interactive?: boolean;
}) {
  const marks = ctx.marks(card.id);
  const hover = useInspectHover(card);
  const sick = card.summoningSickness && (card.cardTypes ?? []).includes('CREATURE');

  return (
    <button
      type="button"
      data-object-id={card.id}
      aria-label={`${card.displayName || card.name}${card.tapped ? ', tapped' : ''}${sick ? ', summoning sick' : ''}`}
      onClick={interactive ? clickHandler(ctx.gameId, card) : undefined}
      onContextMenu={interactive ? pinHandler(card) : undefined}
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
      {(card.damage ?? 0) > 0 ? (
        <Tooltip
          title="Damage"
          content={`${card.damage} damage marked this turn. It wears off in the cleanup step.`}
        >
          <span className="board-overlay tabular absolute right-1 bottom-[26px] z-20 rounded-[5px] bg-danger px-1.5 text-[12px] leading-[18px] font-bold text-bg-0 shadow-[0_1px_4px_rgb(0_0_0/0.7)]">
            −{card.damage}
          </span>
        </Tooltip>
      ) : null}
      <CounterPills
        counters={card.counters}
        className="board-overlay absolute top-1 left-1 max-w-[calc(100%-1.75rem)]"
      />
      {/* one bottom strip: status chips from the left, P/T on the right; chips that don't fit wrap upward
          instead of running under the P/T */}
      <span className="board-overlay pointer-events-none absolute inset-x-1 bottom-1 z-20 flex items-end justify-between gap-0.5 *:pointer-events-auto">
        <StatusIcons card={card} attacking={attacking} blocking={blocking} count={count} />
        <span className="shrink-0">
          <StatBadge card={card} damage={card.damage} />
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

/**
 * Bottom-left status chips on a permanent: how many are stacked, then combat role, then what kind of object it
 * is. Each has its own icon and tooltip so colour is never the only signal.
 */
function StatusIcons({
  card,
  attacking,
  blocking,
  count,
}: {
  card: PermanentView;
  attacking?: boolean;
  blocking?: boolean;
  count?: number;
}) {
  // same height and corner as the P/T badge so the bottom strip reads as one set
  const chip =
    'flex size-[18px] items-center justify-center rounded-[5px] shadow-[0_1px_4px_rgb(0_0_0/0.7)] [&>svg]:size-3';
  const quiet = clsx(chip, 'bg-bg-0/85 text-fg-2 ring-1 ring-line-strong');
  const icons: { key: string; title: string; content: string; className: string; icon: ReactNode }[] = [];
  if (attacking)
    icons.push({
      key: 'attacking',
      title: 'Attacking',
      content: 'Declared as an attacker this combat.',
      className: clsx(chip, 'bg-danger text-bg-0'),
      icon: <Swords strokeWidth={2.5} />,
    });
  else if (blocking)
    icons.push({
      key: 'blocking',
      title: 'Blocking',
      content: 'Blocking an attacking creature this combat.',
      className: clsx(chip, 'bg-mtg-u text-bg-0'),
      icon: <Shield strokeWidth={2.5} />,
    });
  if (card.isToken)
    icons.push({
      key: 'token',
      title: 'Token',
      content: KEYWORDS.token ?? '',
      className: quiet,
      icon: <Coins />,
    });
  if (card.copy)
    icons.push({
      key: 'copy',
      title: 'Copy',
      content: 'A copy of another object: it has the copied values, not its own printed ones.',
      className: quiet,
      icon: <Copy />,
    });
  if (card.faceDown)
    icons.push({
      key: 'facedown',
      title: 'Face down',
      content:
        "A face-down 2/2 with no name, text or types. Its controller can look at it; it's turned face up by a special action or effect.",
      className: quiet,
      icon: <Sparkles />,
    });
  if (!card.phasedIn)
    icons.push({
      key: 'phased',
      title: 'Phased out',
      content: "Treated as though it doesn't exist until its controller's next untap step.",
      className: quiet,
      icon: <CircleDashed />,
    });
  if (!count && !icons.length) return <span />;
  return (
    <span className="flex min-w-0 flex-wrap-reverse gap-0.5">
      {count ? (
        <Tooltip
          title={`${count} copies`}
          content="Identical cards in the same state, shown as one stack to save space."
        >
          <span className="tabular flex h-[18px] items-center rounded-[5px] bg-bg-0/90 px-1.5 text-[12px] leading-[18px] font-bold text-fg shadow-[0_1px_4px_rgb(0_0_0/0.7)] ring-1 ring-line-strong">
            ×{count}
          </span>
        </Tooltip>
      ) : null}
      {icons.map((i) => (
        <Tooltip key={i.key} title={i.title} content={i.content}>
          <span className={i.className}>{i.icon}</span>
        </Tooltip>
      ))}
    </span>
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
      onContextMenu={pinHandler(card, self)}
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
      onContextMenu={pinHandler(card)}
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
      // a card with its own menu (trigger order) keeps right-click for that menu
      onContextMenu={onContextMenu ?? pinHandler(card)}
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
