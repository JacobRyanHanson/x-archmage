/**
 * The table's geometry, in one place for the components that draw it and the fitter that sizes it.
 *
 * Battlefield auto-fit: every permanent stays visible as a full card — never overlapping, never hidden. Cards shrink
 * as a board grows, down to READABLE_WIDTH. Each board also reports the height it needs at that size
 * (neededHeight), and the table gives every board at least that much, scrolling as a whole when the boards don't
 * all fit. Rows wrap when wide. Pure so it can be tested and reused for any number of players.
 */
import type { CSSProperties } from 'react';
import { CARD_RATIO } from '@/components/mtg/cardGeometry';
import type { PermanentView } from '@/bridge/types';
import { placedKeywords } from './keywords';
import type { BattlefieldRows, PermanentGroup } from './model';

/** how much of each attachment shows above the permanent it is attached to */
export const ATTACHMENT_PEEK = 22;
/** px between permanents (and between the lines they wrap onto) */
export const ITEM_GAP = 8;
/** the extra space between a board's segments (lands | other permanents), on top of the gaps either side */
export const SEGMENT_GAP = 12;
const GROUP_GAP = ITEM_GAP + SEGMENT_GAP + ITEM_GAP;
/** smallest card that stays legible (art, P/T badge, counters) */
export const READABLE_WIDTH = 60;

/** a permanent tile's width at each battlefield card size (Preferences) */
export const TILE_WIDTH = { sm: 76, md: 92, lg: 112 } as const;

/** each card behind a stack's front card peeks out this far up and to the right */
export const STACK_STEP = 4;
/** at most this many cards show behind a stack's front card */
const STACK_BEHIND_MAX = 3;
/** a keyword tag sticks out this far from the edge of its card (PermanentTile's KeywordTags) */
export const TAG_OUT = 16;
/** this many keyword tags always fit down the left of a card, on the smallest card */
export const TAGS_ALWAYS_FIT = 3;
/** an attacker steps this far toward its defender (Arena) */
export const ATTACK_STEP = 10;
/** a hovered or focused permanent rises this far */
export const HOVER_LIFT = 4;
/** the combat outline drawn around a highlighted permanent (markClass: outline-2 outline-offset-2) */
export const COMBAT_OUTLINE = 4;

/* The least room the table gives (GameScreen shares out the rest). */
/** an opponent's board, however few cards it has */
export const MIN_BOARD_HEIGHT = 110;
/** beside your board, the opponents' area keeps their plates (at least this tall) and a line of readable cards */
export const MIN_PLATE_HEIGHT = 57;
export const MIN_CARD_LINE_HEIGHT = 130;
/** your board: never shorter than this open, and this tall folded (one short line that scrolls) */
export const MIN_MY_BOARD_HEIGHT = 150;
export const FOLDED_BOARD_HEIGHT = 140;

/** always even, like the widths fitLayout picks: a card centred on its footprint then sits on whole pixels */
function tileHeight(width: number): number {
  return 2 * Math.round((width * CARD_RATIO) / 2);
}

/** whether the browser supports CSS `zoom` (the battlefield zoom uses it, else scales the card sizes) */
export const CSS_ZOOM = typeof CSS !== 'undefined' && CSS.supports('zoom', '2');

/**
 * The CSS variables a permanent's size is drawn from (card width and height in px). The battlefield sets them once
 * for all its cards, so a resize restyles the cards without re-rendering them.
 */
export function tileSizeVars(width: number): CSSProperties {
  return { ['--tw' as string]: `${width}px`, ['--th' as string]: `${tileHeight(width)}px` };
}

/** whether a stack holds tapped and untapped copies: the untapped in front, the tapped lying behind them */
export function mixedStack(group: PermanentGroup): boolean {
  return !group.top.tapped && group.members.some((m) => m.tapped);
}

/**
 * The cards a stack shows, front first: its front card and up to STACK_BEHIND_MAX behind. A mixed stack shows some
 * of each (at least one tapped, two when there are), so both its states can be seen.
 */
export function shownMembers(group: PermanentGroup): PermanentView[] {
  const total = STACK_BEHIND_MAX + 1;
  if (!mixedStack(group)) return group.members.slice(0, total);
  const untapped = group.members.filter((m) => !m.tapped);
  const tapped = group.members.filter((m) => m.tapped);
  const shownTapped = Math.min(tapped.length, Math.max(2, total - untapped.length));
  return [...untapped.slice(0, total - shownTapped), ...tapped.slice(0, shownTapped)];
}

/** how many cards show behind a stack's front card (as many as shownMembers gives, without building the list) */
export function stackDepth(group: PermanentGroup): number {
  return Math.min(group.members.length - 1, STACK_BEHIND_MAX);
}

/** a tapped card, or a mixed stack's tapped copies, lie on their side: the footprint is a card's height wide */
const landscape = (group: PermanentGroup) => group.members.some((m) => m.tapped);

/**
 * Room beside the front card for its keyword tags (KeywordTags), which stick out of its left edge, and of the stack's
 * right edge when there may be more than fit down the left. A tapped front card's stick out of its top and bottom
 * instead, into the room its upright height leaves: none beside it.
 */
export function tagRoom(group: PermanentGroup): { left: number; right: number } {
  if (group.top.tapped) return { left: 0, right: 0 };
  const count = placedKeywords(group.top.rules).tags.length;
  // a mixed stack's right-hand tags stand on its front card's right edge, over its tapped copies: no room past them
  return { left: count ? TAG_OUT : 0, right: count > TAGS_ALWAYS_FIT && !mixedStack(group) ? TAG_OUT : 0 };
}

const tagWidth = (group: PermanentGroup) => {
  const room = tagRoom(group);
  return room.left + room.right;
};

/**
 * Footprint of a tile at `width`: its stack and attachments included. A tapped card turns where it stands, as on a
 * table: as wide as a card on its side, and as tall as it was upright (centred in that height), so tapping or
 * untapping never moves a card up or down its line. A mixed stack is the same: its front card upright, its tapped
 * copies lying behind it.
 */
export function footprint(group: PermanentGroup, width: number): { w: number; h: number } {
  const depth = stackDepth(group) * STACK_STEP;
  const height = tileHeight(width);
  return {
    w: (landscape(group) ? height : width) + depth + tagWidth(group),
    h: height + group.attachments.length * ATTACHMENT_PEEK + depth,
  };
}

/** The same footprint as CSS lengths from the card size variables (tileSizeVars), as PermanentTile draws it. */
export function footprintCss(group: PermanentGroup): { w: string; h: string } {
  const depth = stackDepth(group) * STACK_STEP;
  return {
    w: `calc(${landscape(group) ? 'var(--th)' : 'var(--tw)'} + ${depth + tagWidth(group)}px)`,
    h: `calc(var(--th) + ${group.attachments.length * ATTACHMENT_PEEK + depth}px)`,
  };
}

/** Height needed for one visual row (wrapping into lines when wider than `available`). */
function rowHeight(segments: PermanentGroup[][], width: number, available: number): number {
  let total = 0;
  let lineWidth = 0;
  let lineHeight = 0;
  segments.forEach((segment, s) => {
    segment.forEach((group, i) => {
      const size = footprint(group, width);
      const gap = lineWidth === 0 ? 0 : i === 0 && s > 0 ? GROUP_GAP : ITEM_GAP;
      // a few px of slack: the browser wraps on sub-pixel sizes, a hair earlier than exact arithmetic
      if (lineWidth > 0 && lineWidth + gap + size.w > available - 4) {
        total += lineHeight + ITEM_GAP;
        lineWidth = size.w;
        lineHeight = size.h;
      } else {
        lineWidth += gap + size.w;
        lineHeight = Math.max(lineHeight, size.h);
      }
    });
  });
  return total + lineHeight;
}

/** whether the segments fit on one line at `width`, without wrapping (rowHeight's arithmetic) */
function oneLine(segments: PermanentGroup[][], width: number, available: number): boolean {
  let lineWidth = 0;
  segments.forEach((segment, s) =>
    segment.forEach((group, i) => {
      const gap = lineWidth === 0 ? 0 : i === 0 && s > 0 ? GROUP_GAP : ITEM_GAP;
      lineWidth += gap + footprint(group, width).w;
    }),
  );
  return lineWidth <= available - 4;
}

function layoutHeight(rows: BattlefieldRows, width: number, availableWidth: number, merged = false): number {
  if (merged) return rowHeight([rows.creatures, rows.lands, rows.other], width, availableWidth);
  const creatures = rowHeight([rows.creatures], width, availableWidth);
  const base = rowHeight([rows.lands, rows.other], width, availableWidth);
  // the line break between them costs nothing (Permanents spaces lines with the cards' own margins), so creatures
  // get their own line whenever that takes no more lines than sharing one
  return creatures + base + (creatures && base ? ITEM_GAP : 0);
}

export interface BoardFit {
  width: number;
  /** creatures and lands share one wrapping row */
  merged: boolean;
}

const canMerge = (rows: BattlefieldRows) =>
  rows.creatures.length > 0 && rows.lands.length + rows.other.length > 0;

/**
 * Height a board needs to show every card at `min` px wide (READABLE_WIDTH, scaled by the table zoom); the table
 * gives it at least this.
 */
export function neededHeight(rows: BattlefieldRows, availableWidth: number, min = READABLE_WIDTH): number {
  if (availableWidth <= 0) return 0;
  const split = layoutHeight(rows, min, availableWidth);
  return canMerge(rows) ? Math.min(split, layoutHeight(rows, min, availableWidth, true)) : split;
}

/**
 * The biggest cards that fit: every card on one line when they all fit on it; else creatures and lands on separate
 * rows (a duel's usual look) whenever that fits at a readable size, otherwise one shared wrapping row (short
 * multiplayer panes). The table always grants at least
 * neededHeight, so one of them fits at READABLE_WIDTH.
 */
export function fitLayout(
  rows: BattlefieldRows,
  max: number,
  availableWidth: number,
  availableHeight: number,
  /** the smallest width the table makes room for (READABLE_WIDTH, scaled by the table zoom) */
  min = READABLE_WIDTH,
): BoardFit {
  if (availableWidth <= 0 || availableHeight <= 0) return { width: max, merged: false };
  const largest = (merged: boolean) => {
    // even widths only (see tileHeight)
    for (let width = 2 * Math.floor(max / 2); width >= Math.min(min, max); width -= 2) {
      if (layoutHeight(rows, width, availableWidth, merged) <= availableHeight) return width;
    }
    return 0;
  };
  const split = largest(false);
  const together = canMerge(rows) ? largest(true) : 0;
  // every card on one line, as big as split rows would make them: no line of their own for the creatures
  if (
    together &&
    together >= split &&
    oneLine([rows.creatures, rows.lands, rows.other], together, availableWidth)
  )
    return { width: together, merged: true };
  if (split) return { width: split, merged: false };
  if (together) return { width: together, merged: true };
  // not granted its height (your own board on a very full table, or the table still catching up): smaller still
  for (let width = 2 * Math.floor(min / 2) - 2; width >= Math.min(40, min - 2); width -= 2) {
    if (layoutHeight(rows, width, availableWidth) <= availableHeight) return { width, merged: false };
    if (canMerge(rows) && layoutHeight(rows, width, availableWidth, true) <= availableHeight)
      return { width, merged: true };
  }
  const width = Math.min(max, 40);
  const mergedSmaller =
    canMerge(rows) &&
    layoutHeight(rows, width, availableWidth, true) < layoutHeight(rows, width, availableWidth);
  return { width, merged: mergedSmaller };
}
