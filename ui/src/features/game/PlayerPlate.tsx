/**
 * A player's identity and resources: life (the largest number on screen), zones, mana pool, clock and
 * designations. Clicking the portrait sends the player id (player targets, §3); clicking mana unlocks pool mana
 * (§6.5); zone counters open local windows.
 */
import clsx from 'clsx';
import { animate, motion, useMotionValue, useTransform } from 'motion/react';
import {
  Biohazard,
  BookOpen,
  BookOpenText,
  Castle,
  Circle,
  Crown,
  Eye,
  Flag,
  Gauge,
  Hand,
  Layers,
  Radiation,
  Skull,
  Sparkle,
  Star,
  Ticket,
  Timer,
  Zap,
} from 'lucide-react';
import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { GameView, PlayerView } from '@/bridge/types';
import { COLORLESS, MANA_COLORS } from '@/components/mtg/manaColors';
import { ManaSymbol } from '@/components/mtg/RichText';
import { COUNTERS, DESIGNATIONS, ZONES } from '@/components/mtg/glossary';
import { Tooltip } from '@/components/ui/primitives';
import { useNow } from '@/lib/useNow';
import { usePrefs } from '@/state/prefs';
import { sendManaType, sendUUID, type ManaType } from './actions';
import { formatClock, type Highlighting } from './model';
import { usePlayerAvatar } from '@/components/mtg/useAvatar';
import { tintFor } from './playerTint';
import { useTable } from './table-store';
import type { ZoneKind } from './zoneOptions';

/** the pool's six kinds of mana, WUBRG then colorless */
const POOL = [...MANA_COLORS, COLORLESS] satisfies { key: keyof PlayerView['manaPool']; type: ManaType }[];

// memo: the table re-renders whenever it shares out room again (each resize); a plate only when its player changes
export const PlayerPlate = memo(function PlayerPlate({
  gameId,
  game,
  player,
  isMe,
  hl,
  compact = false,
}: {
  gameId: string;
  game: GameView;
  player: PlayerView;
  isMe: boolean;
  hl: Highlighting;
  /** a banner across the top of a multiplayer opponent's pane (smaller portrait, everything on one wrapping line) */
  compact?: boolean;
}) {
  const target = hl.playerTarget(player.playerId);
  const mine = usePrefs((s) => s.myColor);
  const tint = isMe ? mine : tintFor(player.name);
  // the player's avatar (usePlayerAvatar) with a light shade at its centre only, so the life total on it stays
  // readable while the portrait itself stays clear
  const avatarSrc = usePlayerAvatar(player, isMe);
  const hasAvatar = !!avatarSrc;
  const showZone = useTable((s) => s.showZone);
  // the zone opens in the side panel's Zones tab
  const open = (kind: ZoneKind) => showZone(`${kind}:${player.playerId}`);
  const seesHand = !isMe && !!game.myPlayerId && !!game.watchedHands?.[player.name];
  const command = Object.fromEntries((player.commandList ?? []).map((o) => [String(o.id), o as never]));

  const face = (
    <button
      type="button"
      data-player-id={player.playerId}
      // arrows meet its rim, not its square box (CombatArrows)
      data-shape="round"
      onClick={(e) => e.button === 0 && sendUUID(gameId, player.playerId)}
      aria-label={`${player.name}, ${player.life} life${target ? ', can be targeted' : ''}`}
      className={clsx(
        'relative flex shrink-0 cursor-pointer items-center justify-center rounded-full font-display font-bold transition-shadow duration-[var(--dur-base)]',
        compact ? 'size-10' : 'size-14',
        target === 'selected'
          ? 'shadow-[var(--glow-selected)]'
          : target === 'choosable'
            ? 'animate-target-pulse'
            : player.isActive
              ? 'shadow-[0_0_0_2px_var(--color-accent)]'
              : 'shadow-[inset_0_0_0_1px_var(--color-line-strong)]',
        player.hasLeft && 'opacity-40 grayscale',
      )}
      style={
        hasAvatar
          ? {
              background: `radial-gradient(circle at 50% 50%, rgb(0 0 0 / 0.42) 0%, rgb(0 0 0 / 0.18) 50%, transparent 72%), center / cover url("${avatarSrc}"), var(--color-bg-3)`,
              color: '#fff',
            }
          : {
              background: `radial-gradient(120% 120% at 30% 20%, ${tint}55, ${tint}14 60%, transparent), var(--color-bg-3)`,
              color: tint,
            }
      }
    >
      <LifeTotal life={player.life} compact={compact} />
    </button>
  );
  // a player who left: said on the portrait itself, under their life total (the portrait fades, the word doesn't)
  const portrait = player.hasLeft ? (
    <span className="relative flex shrink-0">
      {face}
      <span className="pointer-events-none absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded-[4px] bg-danger px-1 text-[9px] leading-[13px] font-semibold tracking-wide text-white uppercase shadow-card">
        Left
      </span>
    </span>
  ) : (
    face
  );

  // dense: the banner's two stacked rows (zones over mana), together no taller than its portrait
  const zones = (dense?: boolean) => (
    <div className={clsx('flex items-center', dense ? 'gap-0.5' : 'gap-1')}>
      <ZoneChip
        dense={dense}
        icon={<BookOpen />}
        label="Library"
        count={player.libraryCount}
        onClick={player.topCard ? () => open('library') : undefined}
        why="Its cards are face down, so there's nothing to look through"
      />
      <ZoneChip
        dense={dense}
        icon={<Hand />}
        label="Hand"
        count={player.handCount}
        // a hand you're let see (watchedHands) opens in the Zones tab, as the graveyard does; a watcher's are in the
        // hand strip instead
        onClick={seesHand ? () => showZone(`hand:${player.name}`) : undefined}
        why={
          isMe
            ? 'Your hand shows at the foot of the table'
            : game.watchedHands?.[player.name]
              ? 'Their hand shows at the foot of the table'
              : "An opponent's hand is hidden from you"
        }
      />
      <ZoneChip
        dense={dense}
        icon={<Skull />}
        label="Graveyard"
        count={Object.keys(player.graveyard ?? {}).length}
        active={hl.zoneHasAction(player.graveyard)}
        onClick={() => open('graveyard')}
      />
      <ZoneChip
        dense={dense}
        icon={<Eye />}
        label="Exile"
        count={Object.keys(player.exile ?? {}).length}
        active={hl.zoneHasAction(player.exile)}
        onClick={() => open('exile')}
      />
      {(player.commandList ?? []).length ? (
        <ZoneChip
          dense={dense}
          icon={<Layers />}
          label="Command zone"
          count={player.commandList.length}
          active={hl.zoneHasAction(command)}
          onClick={() => open('command')}
        />
      ) : null}
      {isMe && Object.keys(player.sideboard ?? {}).length ? (
        <ZoneChip
          dense={dense}
          icon={<Layers />}
          label="Sideboard"
          count={Object.keys(player.sideboard).length}
          active={hl.zoneHasAction(player.sideboard)}
          onClick={() => open('sideboard')}
        />
      ) : null}
    </div>
  );
  const designations = [
    ...(player.monarch ? [{ icon: <Crown />, label: 'Monarch' }] : []),
    ...(player.initiative ? [{ icon: <Flag />, label: 'Initiative' }] : []),
    ...(player.designationNames ?? []).map((d) => ({ icon: DESIGNATION_ICONS[d] ?? <Sparkle />, label: d })),
  ];
  /* designations then counters, one tag each: the plate's last row; in a banner, beside the zones and mana */
  const hasStatus = designations.length > 0 || (player.counters ?? []).length > 0;
  const tags = (size?: TagSize): [ReactNode[], ReactNode[]] => [
    designations.map((d) => <Badge key={d.label} icon={d.icon} label={d.label} tag size={size} />),
    (player.counters ?? []).map((c) => (
      <PlayerCounter key={c.name} name={c.name} count={c.count} size={size} />
    )),
  ];

  /** under the name, dot-separated: the match score as pips (one per win needed,
   filled per win), and the clock */
  const clock = <Clock game={game} player={player} />;
  const meta = (
    <div className="mt-1 flex items-center gap-1.5 text-2xs whitespace-nowrap text-fg-muted empty:hidden">
      {[
        player.winsNeeded > 1 ? (
          <Tooltip
            key="wins"
            title={`Match score · ${player.wins}/${player.winsNeeded}`}
            content={`Games won so far. ${player.winsNeeded} wins take the match.`}
          >
            <span
              className="flex items-center gap-1 py-1"
              aria-label={`${player.wins} of ${player.winsNeeded} wins`}
            >
              {Array.from({ length: player.winsNeeded }, (_, i) => (
                <span
                  key={i}
                  className={clsx('size-1.5 rounded-full', i < player.wins ? 'bg-accent' : 'bg-white/20')}
                />
              ))}
            </span>
          </Tooltip>
        ) : null,
        game.priorityTime > 0 && game.priorityTime !== NO_TIMER ? <span key="clock">{clock}</span> : null,
      ]
        .filter(Boolean)
        .flatMap((item, i) =>
          i
            ? [
                <span key={`dot${i}`} className="opacity-50">
                  ·
                </span>,
                item,
              ]
            : [item],
        )}
    </div>
  );

  if (compact) {
    // multiplayer opponents: the same pieces as your plate, laid out as one banner across the top of their pane
    // so their board gets the pane's full width; it wraps onto a second line only when the pane is narrow
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {portrait}
          <div className="min-w-0">
            <span className="block max-w-36 truncate text-[13px] font-semibold text-fg">{player.name}</span>
            {meta}
          </div>
        </div>
        {/* zones over mana, two short rows that together stand no taller than the portrait; the player's
          counters and designations to their right in the same two rows */}
        {/* basis-0: stays beside the name while the zones and one tile fit; extra tiles wrap into more rows */}
        <div className="flex min-w-0 grow basis-0 items-center gap-3">
          <div className="-ml-1 flex shrink-0 flex-col">
            {zones(true)}
            <ManaPool gameId={gameId} player={player} dense />
          </div>
          {hasStatus ? <BannerStatus tags={tags} /> : null}
        </div>
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col">
      <div
        className={clsx(
          'relative flex w-full flex-col gap-2.5 rounded-lg p-3 transition-[background-color,box-shadow] duration-[var(--dur-base)]',
          player.isActive ? 'bg-bg-2 shadow-[inset_0_0_0_1px_rgb(226_179_86/0.35)]' : 'surface-1',
          'justify-end',
        )}
      >
        <div className="flex items-center gap-3">
          {portrait}
          <div className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-fg">{player.name}</span>
            {meta}
          </div>
        </div>

        {/* zone and mana buttons carry hover padding around their icons; pull it into the row gap so every
          row on the plate is the same visible distance apart */}
        <div className="-mx-1.5 -my-1.5">{zones()}</div>
        <ManaPool gameId={gameId} player={player} />
        {/* designations and counters, last on the plate */}
        {hasStatus ? (
          <div className="flex flex-wrap gap-1" aria-label="Player status">
            {tags().flat()}
          </div>
        ) : null}
      </div>
    </div>
  );
});

/** the designations a player keeps (Designation.getName); one the table doesn't know shows a sparkle */
const DESIGNATION_ICONS: Record<string, ReactNode> = {
  "City's Blessing": <Castle />,
  Speed: <Gauge />,
  'Enduring Story': <BookOpenText />,
};

/** Tinted per counter so they never read as mana (mana chips are neutral pills). */
const COUNTER_ICONS: Record<string, { icon: ReactNode; tint: string }> = {
  poison: { icon: <Biohazard />, tint: 'bg-mtg-g/15 text-mtg-g ring-mtg-g/40' },
  energy: { icon: <Zap />, tint: 'bg-warning/15 text-warning ring-warning/40' },
  experience: { icon: <Star />, tint: 'bg-mtg-b/15 text-mtg-b ring-mtg-b/40' },
  rad: { icon: <Radiation />, tint: 'bg-success/15 text-success ring-success/40' },
  ticket: { icon: <Ticket />, tint: 'bg-info/15 text-info ring-info/40' },
};

/** a banner's tags: tiles as tall as the zone and mana rows beside them, or, when those don't fit, small tags
 in the same two 20px rows as the zone and mana counts */
type TagSize = 'tall' | 'small';

/** A banner's designations and counters: tall tiles while they all fit on the line, else small two-row tags. An
 unseen copy of the tall tiles is measured against the room, so they come back as soon as there is room again. */
function BannerStatus({ tags }: { tags: (size: TagSize) => [ReactNode[], ReactNode[]] }) {
  const box = useRef<HTMLDivElement>(null);
  const tall = useRef<HTMLDivElement>(null);
  const [small, setSmall] = useState(false);
  useLayoutEffect(() => {
    const check = () => {
      if (box.current && tall.current) setSmall(tall.current.scrollWidth > box.current.clientWidth);
    };
    check();
    const observer = new ResizeObserver(check);
    if (box.current) observer.observe(box.current);
    if (tall.current) observer.observe(tall.current);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} className="relative min-w-0 flex-1" aria-label="Player status">
      <div
        ref={tall}
        aria-hidden
        inert
        className="pointer-events-none invisible absolute top-0 left-0 flex gap-1"
      >
        {tags('tall').flat()}
      </div>
      {small ? <SmallRows tags={tags('small')} /> : <div className="flex gap-1">{tags('tall').flat()}</div>}
    </div>
  );
}

/** designations over counters, each row packed to the left; one kind alone splits evenly over both rows */
function SmallRows({ tags: [designations, counters] }: { tags: [ReactNode[], ReactNode[]] }) {
  let rows = [designations, counters];
  if (!designations.length || !counters.length) {
    const all = [...designations, ...counters];
    const half = Math.ceil(all.length / 2);
    rows = [all.slice(0, half), all.slice(half)];
  }
  return (
    <div className="flex flex-col">
      {rows.map((row, i) => (
        <div key={i} className="flex gap-1">
          {row}
        </div>
      ))}
    </div>
  );
}

/** Player counters are tinted status tags under the life total (poison also shows how close to 10 it is). */
function PlayerCounter({ name, count, size }: { name: string; count: number; size?: TagSize }) {
  const known = COUNTER_ICONS[name.toLowerCase()];
  return (
    <Tooltip
      title={`${name} counter${count === 1 ? '' : 's'}`}
      content={`${count} on this player. ${COUNTERS[name.toLowerCase()] ?? ''}`}
    >
      <span
        className={clsx(
          'tabular flex items-center gap-1 rounded-md px-1.5 text-xs font-bold ring-1',
          size === 'tall'
            ? 'h-10 min-w-8 flex-col justify-center gap-1 px-1 leading-none [&_svg]:size-3.5'
            : size === 'small'
              ? 'my-0.5 h-4 ring-inset [&_svg]:size-3'
              : 'h-6 [&_svg]:size-3.5',
          known?.tint ?? 'bg-white/6 text-fg-2 ring-line-strong',
        )}
        aria-label={`${count} ${name}`}
      >
        {known?.icon ?? <Circle />}
        <span>
          {count}
          {name.toLowerCase() === 'poison' ? <span className="font-medium opacity-60">/10</span> : null}
        </span>
      </span>
    </Tooltip>
  );
}

/** A designation (Monarch, Initiative…): a small dot beside the name, or a status-row tag on full plates. */
function Badge({
  icon,
  label,
  tag,
  size,
}: {
  icon: ReactNode;
  label: string;
  tag?: boolean;
  size?: TagSize;
}) {
  return (
    <Tooltip title={label} content={DESIGNATIONS[label] ?? 'A designation this player currently holds.'}>
      <span
        aria-label={label}
        className={clsx(
          'flex items-center justify-center bg-accent/15 text-accent',
          !tag
            ? 'size-4.5 rounded-full [&>svg]:size-3'
            : size === 'tall'
              ? 'h-10 w-8 rounded-md ring-1 ring-accent/40 [&>svg]:size-4'
              : size === 'small'
                ? 'my-0.5 size-4 rounded-[5px] ring-1 ring-accent/40 ring-inset [&>svg]:size-3'
                : 'size-6 rounded-md ring-1 ring-accent/40 [&>svg]:size-3.5',
        )}
      >
        {icon}
      </span>
    </Tooltip>
  );
}

function ZoneChip({
  icon,
  label,
  count,
  onClick,
  why,
  active,
  dense,
}: {
  icon: ReactNode;
  label: string;
  count: number;
  onClick?: () => void;
  /** without an onClick: why it opens nothing */
  why?: string;
  active?: boolean;
  /** a size down, for the opponents' banners */
  dense?: boolean;
}) {
  return (
    <Tooltip
      title={`${label} · ${count}`}
      content={
        <>
          {ZONES[label] ?? ''}
          {!onClick && why ? <span className="mt-1 block text-fg-muted">{why}</span> : null}
        </>
      }
    >
      <button
        type="button"
        onClick={onClick}
        // not `disabled`: it still shows what it is, and why it opens nothing, on hover
        aria-disabled={!onClick || undefined}
        aria-label={`${label}: ${count}`}
        className={clsx(
          'tabular flex items-center gap-1 rounded-sm px-1.5 text-xs transition-colors duration-150 [&>svg]:size-3.5',
          dense ? 'h-5' : 'h-7',
          !onClick && 'cursor-default',
          active
            ? 'bg-accent/15 text-accent ring-1 ring-accent/50'
            : clsx('text-fg-2', onClick && 'hover:bg-white/6 hover:text-fg'),
        )}
      >
        {icon}
        {count}
      </button>
    </Tooltip>
  );
}

function ManaPool({
  gameId,
  player,
  dense,
}: {
  gameId: string;
  player: PlayerView;
  /** a size down, inline (opponents' banners) */
  dense?: boolean;
}) {
  const pool = player.manaPool;
  return (
    <div
      className={dense ? 'flex items-center' : '-mx-1 -mt-2.5 -mb-2 flex justify-between'}
      aria-label="Mana pool"
    >
      {POOL.map((m) => {
        const amount = pool?.[m.key] ?? 0;
        const name = `${m.name} mana`;
        return (
          <Tooltip
            key={m.key}
            title={`${name} · ${amount}`}
            content={
              amount > 0
                ? 'Floating in the mana pool. Click to spend it on the current cost. Unspent mana empties between steps.'
                : `No ${name.toLowerCase()} in the pool. Mana you produce floats here until it's spent or the step ends.`
            }
          >
            <button
              type="button"
              aria-label={`${name}: ${amount}`}
              // sent at any amount, as the old panel did; the server ignores it outside a mana payment (§6.5)
              onClick={() => sendManaType(gameId, player.playerId, m.type)}
              className={clsx(
                'tabular flex items-center justify-center gap-0.5 rounded-md px-1 font-semibold transition-colors',
                dense ? 'h-5 text-xs' : 'h-8 text-[13px]',
                amount > 0
                  ? 'text-fg hover:bg-white/10'
                  : 'cursor-default text-fg-muted/70 [&>i]:opacity-30 [&>i]:grayscale-[60%]',
              )}
            >
              <ManaSymbol symbol={m.letter} size="sm" />
              {amount}
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}

/** Life counts with an overshoot when it changes and a brief red/green flash for the direction. */
function LifeTotal({
  life,
  compact,
}: {
  life: number;
  /** the smaller portrait of a multiplayer opponent's banner */
  compact?: boolean;
}) {
  const value = useMotionValue(life);
  const rounded = useTransform(value, (v) => Math.round(v));
  const [delta, setDelta] = useState<number | null>(null);
  const previous = useRef(life);
  useEffect(() => {
    if (previous.current === life) return;
    setDelta(life - previous.current);
    previous.current = life;
    const controls = animate(value, life, { duration: 0.45, ease: [0.34, 1.56, 0.64, 1] });
    const timer = window.setTimeout(() => setDelta(null), 1200);
    return () => {
      controls.stop();
      window.clearTimeout(timer);
    };
  }, [life, value]);
  return (
    <div className="relative flex flex-col items-center">
      <motion.span
        className={clsx(
          'tabular leading-none font-semibold tracking-tight transition-colors duration-500',
          // on the portrait, a soft dark outline keeps the number readable over any art
          'font-sans [text-shadow:0_0_3px_rgb(0_0_0/0.9),0_1px_2px_rgb(0_0_0/0.9)]',
          compact ? 'text-[16px]' : 'text-[22px]',
          delta == null ? 'text-fg' : delta < 0 ? 'text-danger' : 'text-success',
        )}
        aria-label={`${life} life`}
      >
        {rounded}
      </motion.span>
      {delta != null ? (
        <motion.span
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className={clsx(
            'tabular absolute -bottom-4 text-2xs font-semibold',
            delta < 0 ? 'text-danger' : 'text-success',
          )}
        >
          {delta > 0 ? `+${delta}` : delta}
        </motion.span>
      ) : null}
    </div>
  );
}

const NO_TIMER = 2147483647;

/** Priority clock (§6.6): buffer counts down first, then the main time; the server value is a snapshot. */
function Clock({ game, player }: { game: GameView; player: PlayerView }) {
  const enabled = game.priorityTime > 0 && game.priorityTime !== NO_TIMER;
  const running = enabled && player.timerActive;
  // the server's snapshot and when it arrived; a new one is taken in during the render that brings it (React's
  // "adjust state while rendering"), so the old time never shows for a frame
  const key = `${player.priorityTimeLeftSecs}|${player.bufferTimeLeft}|${player.timerActive}`;
  const [clock, setClock] = useState(() => {
    const count = player.priorityTimeLeftSecs === NO_TIMER ? 0 : player.priorityTimeLeftSecs;
    return { key, at: Date.now(), count, buffer: player.bufferTimeLeft };
  });
  if (clock.key !== key)
    setClock((prev) => ({
      key,
      at: Date.now(),
      count: player.priorityTimeLeftSecs === NO_TIMER ? prev.count : player.priorityTimeLeftSecs,
      buffer: player.bufferTimeLeft,
    }));
  // while it runs, one render per second, on the second (counted from the snapshot); a time from before the
  // snapshot counts as none elapsed
  const now = useNow(1000, running, clock.at);
  const { at: snapAt, count: snapCount, buffer: snapBuffer } = clock;
  if (!enabled) return null;
  const elapsed = player.timerActive ? Math.max(0, Math.floor((now - snapAt) / 1000)) : 0;
  const buffer = Math.max(0, snapBuffer - elapsed);
  const count = Math.max(0, snapCount - Math.max(0, elapsed - snapBuffer));
  return (
    <Tooltip
      title="Clock"
      content={
        buffer > 0
          ? `Time left to act. A ${buffer}s free buffer runs down first on each decision.`
          : player.timerActive
            ? 'Time left to act. Running now.'
            : 'Time left to act. Paused while others decide.'
      }
    >
      <span
        className={clsx(
          'tabular flex items-center gap-1 whitespace-nowrap',
          buffer > 0 ? 'text-success' : count < 300 ? 'text-danger' : 'text-fg-2',
          !player.timerActive && 'opacity-60',
        )}
      >
        <Timer className="size-3" />
        {formatClock(count + buffer)}
      </span>
    </Tooltip>
  );
}
