/**
 * Combat arrows (§6.4): attacker → defender (player plate or permanent) in red, grey once blocked (server flag);
 * blocker → each attacker of its group in blue; the top stack object → each of its targets. Positions come from
 * the DOM, so layout stays the single source.
 *
 * The arrows follow their cards whenever something may have moved them, and only then: a new game view or table
 * render (cards glide to new places, boards re-fit), a resize, a scroll, a preference (folds, zoom, the side panel)
 * and frame by frame while a CSS transition runs in the table (hover lifts, taps, a zoom gesture's preview). After
 * the changes that start animations of their own, they keep following for a moment (SETTLE_MS). Each draw reads
 * the few cards' places and rewrites only the paths that moved; an arrow whose card is scrolled or folded out of
 * sight hides instead of pointing at where the card would be.
 */
import { useLayoutEffect, useMemo, useRef } from 'react';
import type { GameView } from '@/bridge/types';
import { usePrefs } from '@/state/prefs';
import { observeSize } from './resize';

type Kind = 'attack' | 'blocked' | 'block' | 'target';

/** one arrow: which objects (by id) it joins; where they are is read from the page */
interface Link {
  key: string;
  from: string;
  to: string;
  kind: Kind;
}

const COLORS: Record<Kind, string> = {
  attack: 'var(--color-danger)',
  blocked: 'var(--color-fg-muted)',
  block: 'var(--color-mtg-u)',
  target: 'var(--color-accent)',
};

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
  /** drawn as a circle or ellipse (a player portrait, marked data-shape="round"), not a rectangle */
  round?: boolean;
}

/** how long the arrows keep following after a change that starts animations (cards gliding, the hand sliding) */
const SETTLE_MS = 800;
/** a CSS transition that never reported its end is given up on after this long */
const TRANSITION_GIVE_UP_MS = 2000;

/** px between an arrow's ends and the card or portrait edge */
const GAP = 3;

/**
 * Where the ray from the box's centre toward (x, y) leaves the box (its rectangle, or its ellipse when round), plus
 * GAP. An arrow that ends there, arriving along that ray, points exactly at the box's centre.
 */
function edgeToward(box: Box, x: number, y: number): [number, number] {
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  const dx = x - cx;
  const dy = y - cy;
  const length = Math.hypot(dx, dy);
  if (length < 1) return [cx, cy];
  const hw = box.width / 2;
  const hh = box.height / 2;
  const t = box.round
    ? 1 / Math.hypot(dx / hw, dy / hh)
    : Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  const out = Math.min(t + GAP / length, 1);
  return [cx + dx * out, cy + dy * out];
}

const centre = (box: Box): [number, number] => [box.left + box.width / 2, box.top + box.height / 2];

/**
 * Combat arrows are gentle arcs from centre to centre, cut at both edges: each end lies on the line from its
 * box's centre to the arc's bend, so the arrow leaves and arrives aimed at the centres. Stack-target arrows leave
 * the stack card's left edge horizontally, so they never cut back across the side panel, and bend onto the
 * target's centre.
 */
function path(kind: Kind, from: Box, to: Box): string {
  const [tx, ty] = centre(to);
  if (kind === 'target') {
    const x1 = from.left - GAP;
    const y1 = from.top + from.height / 2;
    // arrives on the edge facing the stack card, along the line to the target's centre; the handles stay apart
    // from the ends, so the head always has a direction (a target level with the stack gets a straight arrow)
    const [x2, y2] = edgeToward(to, x1, y1);
    const reach = Math.hypot(x2 - x1, y2 - y1) * 0.4;
    const out = Math.hypot(x2 - tx, y2 - ty) || 1;
    const [ux, uy] = [(x2 - tx) / out, (y2 - ty) / out];
    return `M${r(x1)} ${r(y1)} C${r(x1 - reach)} ${r(y1)} ${r(x2 + ux * reach)} ${r(y2 + uy * reach)} ${r(x2)} ${r(y2)}`;
  }
  const [fx, fy] = centre(from);
  const mx = (fx + tx) / 2 + (ty - fy) * 0.12;
  const my = (fy + ty) / 2 - (tx - fx) * 0.12;
  const [x1, y1] = edgeToward(from, mx, my);
  const [x2, y2] = edgeToward(to, mx, my);
  return `M${r(x1)} ${r(y1)} Q${r(mx)} ${r(my)} ${r(x2)} ${r(y2)}`;
}

const r = (n: number) => Math.round(n * 10) / 10;

/** The links the game state asks for: combat (attackers, blockers) and the top stack object's targets. */
function linksOf(game: GameView): Link[] {
  const links: Link[] = [];
  for (const group of game.combat ?? []) {
    for (const attackerId of Object.keys(group.attackers ?? {})) {
      if (group.defenderId)
        links.push({
          key: `a:${attackerId}`,
          from: attackerId,
          to: group.defenderId,
          kind: group.isBlocked ? 'blocked' : 'attack',
        });
      for (const blockerId of Object.keys(group.blockers ?? {}))
        links.push({ key: `b:${blockerId}:${attackerId}`, from: blockerId, to: attackerId, kind: 'block' });
    }
  }
  // the top stack object points at its targets (Arena-style), so you can see what a spell is aimed at
  const top = Object.values(game.stack ?? {}).at(-1);
  for (const targetId of top?.targets ?? [])
    links.push({ key: `t:${top!.id}:${targetId}`, from: top!.id, to: targetId, kind: 'target' });
  return links;
}

/** the nearest ancestor (inside `host`) that clips its content: a scrolling or clipped area */
function clipperOf(el: Element, host: Element): Element | null {
  for (let at = el.parentElement; at && at !== host; at = at.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(at);
    if (overflowX !== 'visible' || overflowY !== 'visible') return at;
  }
  return null;
}

export function CombatArrows({
  game,
  root,
}: {
  game: GameView;
  /** the part of the table the arrows may join (boards, hand, side panel); the arrow layer lies inside it */
  root: HTMLElement | null;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const links = useMemo(() => linksOf(game), [game]);
  const signature = links.map((l) => `${l.key}>${l.to}:${l.kind}`).join('|');
  /** while arrows are shown: draw them now, and keep following the table for a while */
  const arrows = useRef<{ draw: () => void; follow: (ms: number) => void } | null>(null);

  useLayoutEffect(() => {
    const layer = svg.current;
    const host = root;
    if (!layer || !host || links.length === 0) return;
    const groups = new Map<string, SVGGElement>();
    for (const g of layer.querySelectorAll<SVGGElement>('g[data-arrow]')) groups.set(g.dataset.arrow!, g);
    const found = new Map<string, { el: Element; clipper: Element | null; round: boolean }>();
    /** an object's element (the first match, as the table draws it) and its clipping area, kept while attached */
    const lookup = (id: string) => {
      const known = found.get(id);
      if (known?.el.isConnected) return known;
      const el = host.querySelector(`[data-object-id="${id}"], [data-player-id="${id}"]`);
      if (!el) return null;
      const entry = { el, clipper: clipperOf(el, host), round: el.matches('[data-shape="round"]') };
      found.set(id, entry);
      return entry;
    };
    /** the part of the object in view, in the arrow layer's coordinates; null when none of it shows */
    const place = (id: string, origin: DOMRect, k: number): Box | null => {
      const entry = lookup(id);
      if (!entry) return null;
      const box = entry.el.getBoundingClientRect();
      let left = box.left;
      let top = box.top;
      let right = box.right;
      let bottom = box.bottom;
      if (entry.clipper) {
        const c = entry.clipper.getBoundingClientRect();
        left = Math.max(left, c.left);
        top = Math.max(top, c.top);
        right = Math.min(right, c.right);
        bottom = Math.min(bottom, c.bottom);
      }
      if (right - left < 2 || bottom - top < 2) return null;
      return {
        left: (left - origin.left) * k,
        top: (top - origin.top) * k,
        width: (right - left) * k,
        height: (bottom - top) * k,
        round: entry.round,
      };
    };
    const drawn = new Map<string, string>();
    const draw = () => {
      // screen px → the layer's own px (they differ when the table itself is zoomed)
      const origin = layer.getBoundingClientRect();
      const k = origin.width ? layer.clientWidth / origin.width : 1;
      for (const link of links) {
        const g = groups.get(link.key);
        if (!g) continue;
        const from = place(link.from, origin, k);
        const to = place(link.to, origin, k);
        const d = from && to ? path(link.kind, from, to) : '';
        if (drawn.get(link.key) === d) continue;
        drawn.set(link.key, d);
        if (d) for (const p of g.querySelectorAll('path')) p.setAttribute('d', d);
        g.style.visibility = d ? 'visible' : 'hidden';
      }
    };

    // frame by frame while something moves: a follow window, or CSS transitions in the table
    let frame = 0;
    let until = 0;
    const transitions = new Map<EventTarget, number>();
    let lastTransition = 0;
    const loop = () => {
      frame = 0;
      draw();
      const now = performance.now();
      for (const [el, running] of transitions)
        if (running <= 0 || !(el as Node).isConnected) transitions.delete(el);
      if (now - lastTransition > TRANSITION_GIVE_UP_MS) transitions.clear();
      if (transitions.size || now < until) frame = requestAnimationFrame(loop);
    };
    const follow = (ms: number) => {
      until = Math.max(until, performance.now() + ms);
      if (!frame) frame = requestAnimationFrame(loop);
    };
    const transitionStarted = (e: TransitionEvent) => {
      transitions.set(e.target!, (transitions.get(e.target!) ?? 0) + 1);
      lastTransition = performance.now();
      follow(0);
    };
    const transitionEnded = (e: TransitionEvent) => {
      transitions.set(e.target!, (transitions.get(e.target!) ?? 0) - 1);
      lastTransition = performance.now();
      // one more frame, where it lands
      follow(0);
    };
    const scrolled = () => draw();
    host.addEventListener('transitionrun', transitionStarted);
    host.addEventListener('transitionend', transitionEnded);
    host.addEventListener('transitioncancel', transitionEnded);
    // scroll events don't bubble: caught on the way down instead
    host.addEventListener('scroll', scrolled, { capture: true, passive: true });
    const unobserve = observeSize(host, () => {
      draw();
      follow(SETTLE_MS);
    });
    // folds, zoom, the side panel: the boards re-fit and the hand slides
    const unsubscribe = usePrefs.subscribe(() => follow(SETTLE_MS));
    arrows.current = { draw, follow };
    draw();
    follow(SETTLE_MS);
    return () => {
      arrows.current = null;
      cancelAnimationFrame(frame);
      host.removeEventListener('transitionrun', transitionStarted);
      host.removeEventListener('transitionend', transitionEnded);
      host.removeEventListener('transitioncancel', transitionEnded);
      host.removeEventListener('scroll', scrolled, { capture: true });
      unobserve();
      unsubscribe();
    };
    // `signature` names every link; `links` itself is new on every game update
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, root]);

  // every render of the table may have moved cards (a new game view, boards sharing out room again, a multiplayer
  // focus): drawn before paint, then followed while the cards glide to their new places
  useLayoutEffect(() => {
    arrows.current?.draw();
    arrows.current?.follow(SETTLE_MS);
  });

  return (
    <svg
      ref={svg}
      className="pointer-events-none absolute inset-0 z-20 size-full overflow-visible"
      // free to reach past the table's sides and foot (the stack's objects in the side panel), but cut at its top:
      // an arrow never runs over the top bar
      style={{ clipPath: 'inset(0 -100vw -100vh -100vw)' }}
      aria-hidden
    >
      <defs>
        {Object.entries(COLORS).map(([kind, color]) => (
          <marker
            key={kind}
            id={`arrow-${kind}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M0 0 L10 5 L0 10 z" fill={color} />
          </marker>
        ))}
      </defs>
      {links.map((link) => (
        // hidden until the first frame has placed it
        <g key={link.key} data-arrow={link.key} data-to={link.to} style={{ visibility: 'hidden' }}>
          <path stroke="rgb(0 0 0 / 0.5)" strokeWidth={7} fill="none" strokeLinecap="round" />
          <path
            stroke={COLORS[link.kind]}
            strokeWidth={3.5}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={link.kind === 'blocked' ? '6 6' : link.kind === 'target' ? '2 7' : undefined}
            opacity={link.kind === 'target' ? 0.9 : 1}
            markerEnd={`url(#arrow-${link.kind})`}
          />
        </g>
      ))}
    </svg>
  );
}
