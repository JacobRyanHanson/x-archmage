/**
 * One player's side of the table, Arena-style rows: creatures nearest the centre line, lands nearest the player,
 * other permanents (planeswalkers, artifacts, enchantments, battles) beside the lands. Card size is fitted to the
 * measured area (layout.ts): cards shrink down to a readable size, and every board tells the table how much height
 * that takes (onNeedHeight), so the table gives each board room for all its cards (scrolling as a whole if needed).
 */
import clsx from 'clsx';
import { AnimatePresence, motion } from 'motion/react';
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PlayerView } from '@/bridge/types';
import { Tooltip } from '@/components/ui/primitives';
import { usePrefs } from '@/state/prefs';
import { PermanentTile, type TileContext } from './cards';
import {
  ATTACK_STEP,
  COMBAT_OUTLINE,
  CSS_ZOOM,
  fitLayout,
  HOVER_LIFT,
  ITEM_GAP,
  neededHeight,
  READABLE_WIDTH,
  SEGMENT_GAP,
  TILE_WIDTH,
  tileSizeVars,
} from './layout';
import { observeSize } from './resize';
import {
  battlefieldRows,
  filterBoard,
  hiddenGroup,
  type HiddenCards,
  type Highlighting,
  type PermanentGroup,
} from './model';
import { hiddenOn, useTable } from './table-store';

const PAD_X = 16;
/** the padding at the top and the bottom edge */
const PAD_Y = 10;
/**
 * Room for cards moving past their row, beyond the edge padding: an attacker stepping forward, lifted by the hover and
 * wearing its combat outline reaches ATTACK_STEP + HOVER_LIFT + COMBAT_OUTLINE past its place. Half of it is kept at
 * each edge (an attacker may step either way), so cards with room to spare still sit exactly in the middle.
 */
const MOTION_ROOM = 2 * Math.max(0, ATTACK_STEP + HOVER_LIFT + COMBAT_OUTLINE - PAD_Y);
/** how long after the last size change cards keep snapping instead of animating */
const RESIZE_SETTLE_MS = 180;

// memo: the table re-renders whenever it shares out room again (each resize); a board only when its own props change
export const Battlefield = memo(function Battlefield({
  player,
  hl,
  ctx,
  combatIds,
  side,
  onNeedHeight,
}: {
  player: PlayerView;
  hl: Highlighting;
  ctx: TileContext;
  combatIds: Set<string>;
  side: 'mine' | 'theirs';
  /** the section height (px) that shows every card readably, so the table can make room */
  onNeedHeight?: (px: number) => void;
}) {
  // the kinds this board hides (Preferences, and right-click a player's banner): a "+N" tile at the end stands for them
  const filters = useTable((s) => s.boardFilters);
  const everywhere = usePrefs((s) => s.hiddenOnBoards);
  const hiding = useMemo(
    () => hiddenOn(filters, player.playerId, everywhere),
    [filters, player.playerId, everywhere],
  );
  const all = useMemo(() => {
    const marks: Highlighting['marks'] = (id, zone) => hl.marks(id, zone);
    const kept = (id: string) => {
      const m = marks(id, 'BATTLEFIELD');
      return combatIds.has(id) || m.choosable || m.selected;
    };
    const { shown, hidden } = filterBoard(player.battlefield, hiding, kept);
    const rows = battlefieldRows(shown, marks, combatIds);
    if (hidden) rows.other.push(hiddenGroup(hidden));
    return rows;
  }, [player.battlefield, hl, combatIds, hiding]);
  // Ctrl + scroll zoom (GameScreen): CSS zoom on the board scales its cards like the browser's own zoom, so the
  // board measures and fits in zoomed px and reports its need back in the table's px. Without CSS zoom, the card
  // sizes scale instead.
  const zoom = usePrefs((s) => s.boardZoom);
  const cssZoom = CSS_ZOOM ? zoom : 1;
  const sizeZoom = CSS_ZOOM ? 1 : zoom;
  const maxWidth = Math.round(TILE_WIDTH[usePrefs((s) => s.battlefieldCardSize)] * sizeZoom);
  const minWidth = Math.round(READABLE_WIDTH * sizeZoom);
  const section = useRef<HTMLElement>(null);
  const [area, setArea] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = section.current;
    if (!el) return;
    let settle: ReturnType<typeof setTimeout> | undefined;
    let last = { w: 0, h: 0 };
    const measure = () => {
      const next = { w: el.offsetWidth - PAD_X * 2, h: el.offsetHeight - 2 * PAD_Y - MOTION_ROOM };
      if (next.w === last.w && next.h === last.h) return;
      // while the board is being resized (window, side panel, folds) and for a moment after, cards snap to their
      // new size instead of animating there: each resize step would otherwise restart the size transitions
      // mid-flight and the cards stutter. Set on the element, not in state, so it costs no extra render.
      if (last.w > 0) {
        el.dataset.resizing = '';
        clearTimeout(settle);
        settle = setTimeout(() => delete el.dataset.resizing, RESIZE_SETTLE_MS);
      }
      last = next;
      setArea(next);
    };
    measure();
    const stop = observeSize(el, measure);
    return () => {
      stop();
      clearTimeout(settle);
    };
  }, []);
  const { width, merged } = useMemo(
    () => fitLayout(all, maxWidth, area.w, area.h, minWidth),
    [all, maxWidth, area, minWidth],
  );
  const need = useMemo(
    () =>
      onNeedHeight && area.w > 0
        ? Math.ceil((neededHeight(all, area.w, minWidth) + 2 * PAD_Y + MOTION_ROOM) * cssZoom)
        : 0,
    [all, area.w, onNeedHeight, minWidth, cssZoom],
  );
  // reported before paint, so the table's new share of room lands in the same frame
  useLayoutEffect(() => onNeedHeight?.(need), [need, onNeedHeight]);
  // every card sits in one list whichever layout is fitted, so switching between them (a resize can cross the
  // line) only moves cards: none is unmounted and rebuilt. The list re-renders only when the permanents change;
  // the card size reaches the cards as CSS variables (tileSizeVars on the section)
  const lines = useMemo<Line[]>(() => {
    const mine = side === 'mine';
    // nearest the centre line: creatures; nearest the player: lands and other permanents
    if (merged)
      return [
        {
          segments: mine ? [all.creatures, all.other, all.lands] : [all.lands, all.other, all.creatures],
          align: mine ? 'start' : 'end',
        },
      ];
    const creatures: Line = { segments: [all.creatures], align: 'end' };
    const base: Line = { segments: [all.lands, all.other], align: mine ? 'end' : 'start' };
    return mine ? [creatures, base] : [base, creatures];
  }, [all, side, merged]);
  const empty = !all.creatures.length && !all.lands.length && !all.other.length;
  return (
    <section
      ref={section}
      data-board
      aria-label={`${player.name}'s battlefield`}
      className={clsx(
        'relative flex min-h-0 min-w-0 flex-1 flex-col',
        'data-resizing:[&_*]:transition-none!',
        // the cards sit together in the middle of the board; with no room to spare they fill it from the top
        'justify-center-safe',
      )}
      style={{
        paddingLeft: PAD_X,
        paddingRight: PAD_X,
        // the motion room is split between both edges, so cards with room to spare sit exactly in the middle
        paddingTop: PAD_Y + MOTION_ROOM / 2,
        paddingBottom: PAD_Y + MOTION_ROOM / 2,
        ...tileSizeVars(width),
        zoom: cssZoom === 1 ? undefined : cssZoom,
        // zoomed in, the cards' badges (P/T, counters, damage, marks) stay at their 100% size (.board-overlay)
        ['--overlay-zoom' as string]: cssZoom > 1 ? 1 / cssZoom : undefined,
        // while a zoom gesture runs the cards scale inside the board, clipped to it (GameScreen's --board-preview*)
        overflow: 'var(--board-preview-clip, visible)',
      }}
    >
      {/* nothing until the space is measured: cards appear at their fitted size instead of shrinking into it */}
      {area.w ? (
        <div
          style={{
            // a zoom gesture in progress: scale about the middle, where the cards sit (no layout until it lands)
            transform: 'scale(var(--board-preview, 1))',
            transformOrigin: '50% 50%',
            transition: 'transform var(--board-preview-ease, 0s)',
          }}
        >
          <Permanents lines={lines} ctx={ctx} />
        </div>
      ) : null}
      {empty ? (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-fg-muted/60">
          {side === 'mine' ? 'Your battlefield' : `${player.name}'s battlefield`}
        </p>
      ) : null}
    </section>
  );
});

/** One line of the board (creatures, or lands and other permanents, or all merged): its segments in order. */
interface Line {
  segments: PermanentGroup[][];
  /** how cards of different heights (tapped, stacked) line up: toward the centre line */
  align: 'start' | 'end';
}

/**
 * The board's permanents in one wrapping list: a gap between segments (lands | other permanents), a full-width
 * break between lines (creatures | the rest). One list for both layouts, so no card is ever rebuilt by a switch.
 */
const Permanents = memo(function Permanents({ lines, ctx }: { lines: Line[]; ctx: TileContext }) {
  // cards glide to new places only when the contents change (cards come, go, tap, stack); not when the board is
  // resized, re-fitted or moves on the page — they just take their new places, and nothing is measured for it
  const shape = lines
    .flatMap((line) => line.segments)
    .map((groups) =>
      groups
        .map((g) => `${g.key}:${g.members.length}:${g.attachments.length}:${g.top.tapped ? 1 : 0}`)
        .join(','),
    )
    .join('|');
  // the card under the pointer keeps its place as the board changes (tapping lands one after another: the stack
  // stays under the mouse while each tapped land joins the ones beside it): the list shifts by however far the
  // centred line moved it, and eases back once the pointer leaves
  const list = useRef<HTMLDivElement>(null);
  const anchor = useRef<{ key: string; left: number } | null>(null);
  const shift = useRef(0);
  const hold = useCallback(() => {
    const el = list.current;
    const was = anchor.current;
    if (!el || !was) return;
    const item = el.querySelector<HTMLElement>(`[data-key="${CSS.escape(was.key)}"]`);
    if (!item) return void (anchor.current = null);
    const moved = item.offsetLeft - was.left;
    if (!moved) return;
    // even if the cards at the far end go past the board's edge for now: they come back once the pointer leaves
    shift.current -= moved;
    anchor.current = { key: was.key, left: item.offsetLeft };
    el.style.transition = 'none';
    el.style.transform = `translateX(${shift.current}px)`;
  }, []);
  useLayoutEffect(hold);
  const pointAt = (e: React.PointerEvent) => {
    const item = (e.target as HTMLElement).closest<HTMLElement>('[data-key]');
    if (item?.dataset.key) anchor.current = { key: item.dataset.key, left: item.offsetLeft };
  };
  const letGo = () => {
    anchor.current = null;
    const el = list.current;
    if (!el || !shift.current) return;
    shift.current = 0;
    el.style.transition = 'transform 0.36s cubic-bezier(0.2, 0, 0, 1)';
    el.style.transform = '';
  };

  const nodes: React.ReactNode[] = [];
  let before = false; // a card already placed on an earlier line
  lines.forEach((line, l) => {
    const filled = line.segments.filter((g) => g.length);
    if (!filled.length) return;
    if (before) nodes.push(<span key={`break-${l}`} aria-hidden className="h-0 basis-full" />);
    before = true;
    filled.forEach((groups, s) => {
      if (s > 0)
        nodes.push(
          <span key={`gap-${l}-${s}`} aria-hidden className="shrink-0" style={{ width: SEGMENT_GAP }} />,
        );
      for (const group of groups)
        nodes.push(
          <motion.div
            role="listitem"
            key={group.key}
            data-key={group.key}
            className={line.align === 'end' ? 'self-end' : 'self-start'}
            style={{ marginBottom: ITEM_GAP }}
            layout="position"
            layoutDependency={shape}
            initial={{ opacity: 0, scale: 0.85, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, transition: { duration: 0.2, ease: [0.3, 0, 0.8, 0.15] } }}
            transition={{ duration: 0.36, ease: [0.05, 0.7, 0.1, 1] }}
          >
            {group.hidden ? <HiddenTile hidden={group.hidden} /> : <PermanentTile group={group} ctx={ctx} />}
          </motion.div>,
        );
    });
  });
  return (
    <div
      ref={list}
      role="list"
      aria-label="Permanents"
      onPointerOver={pointAt}
      onPointerLeave={letGo}
      className="flex flex-wrap justify-center"
      // lines are spaced by each card's bottom margin, not a row gap: the empty line that breaks creatures from
      // the rest then adds no space (a row gap would sit above and below it). The list's last margin is taken back.
      style={{ columnGap: ITEM_GAP, marginBottom: -ITEM_GAP }}
    >
      {/* a card that left gives up its room only once it has faded: hold the pointed-at card then too */}
      <AnimatePresence initial={false} onExitComplete={() => requestAnimationFrame(hold)}>
        {nodes}
      </AnimatePresence>
    </div>
  );
});

/** The cards a board filter hides, as one card-sized "+N" tile (right-click the player's banner to show them). */
function HiddenTile({ hidden }: { hidden: HiddenCards }) {
  return (
    <Tooltip
      content={
        <span className="flex flex-col">
          <span>{hidden.parts.join(', ')} hidden</span>
          <span className="text-fg-muted">Right-click the player to show them</span>
        </span>
      }
    >
      <div
        aria-label={`${hidden.count} hidden: ${hidden.parts.join(', ')}`}
        className="flex flex-col items-center justify-center rounded-md bg-white/5 text-fg-2 ring-1 ring-line-strong ring-inset"
        style={{ width: 'var(--tw)', height: 'var(--th)' }}
      >
        <span className="tabular text-[15px] font-semibold text-fg">+{hidden.count}</span>
        <span className="text-[10px] text-fg-muted">hidden</span>
      </div>
    </Tooltip>
  );
}
