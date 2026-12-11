import clsx from 'clsx';
import { memo, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { CardView } from '@/bridge/types';
import { CARD_SHAPE } from './cardGeometry';
import { imageUrl, type ImageKey, type ImageVersion } from './imageUrl';
import { colorLetters } from './manaColors';
import { ManaCost, RichText } from './RichText';
import { useTypeLine } from './typeLine';

/**
 * Scryfall full-card sizes (px wide); `srcSet` lets the browser pick by display size × device pixel ratio. `small`
 * (146px) is left out: it is a soft, heavily compressed scan that looks blurry even on small table cards.
 */
const FULL_CARD_WIDTHS: [ImageVersion, number][] = [
  ['normal', 488],
  ['large', 672],
  ['png', 745],
];

/** Same identity the former client used for image lookup (ImageCache#getKey). */
function imageKeyOf(
  card: Pick<CardView, 'name' | 'imageFileName' | 'expansionSetCode' | 'cardNumber' | 'imageNumber'>,
  name?: string,
): ImageKey {
  const fileName =
    card.imageFileName && card.imageFileName.length > 0 ? card.imageFileName : (name ?? card.name);
  return {
    name: fileName.replace(' Token', ''),
    set: card.expansionSetCode,
    number: card.cardNumber ?? '0',
    imageNumber: card.imageNumber ?? 0,
  };
}

/** every full-card size of one printing (each url ending in `suffix`), for `srcSet`; cached, since every table card re-renders on a resize */
const srcSets = new Map<string, string>();
function srcSetOf(key: ImageKey, suffix: string): string {
  const id = imageUrl(key, 'normal') + suffix;
  let set = srcSets.get(id);
  if (!set) {
    set = FULL_CARD_WIDTHS.map(([v, w]) => `${imageUrl(key, v)}${suffix} ${w}w`).join(', ');
    srcSets.set(id, set);
  }
  return set;
}

/** the widest a card is resampled to (Scryfall's lossless png); wider cards use the scans as they are */
const SIZED_MAX = 745;

/**
 * The card resampled (by the bridge, Lanczos) to exactly its box in device pixels, the printed border cut off first
 * for a borderless card. The browser's own shrinking of a 488px scan to a 130px card blurs the printed text; at its
 * exact size the card shows pixel for pixel instead.
 */
function sizedUrl(key: ImageKey, version: ImageVersion, [w, h]: Size, borderless: boolean): string {
  return `${imageUrl(key, version)}&w=${w}&h=${h}${borderless ? '&border=0' : ''}`;
}

/** an image url made by sizedUrl: cut to its box already (an earlier image shown while the new one loads) */
function isSized(src: string): boolean {
  return src.includes('&w=');
}

type Size = readonly [width: number, height: number];

/* One ResizeObserver for every card image: each reports its width in device pixels (the screen's own pixels,
   after page and board zoom; transforms such as a hovered card's lift are left out). */
const sizeCallbacks = new Map<Element, (size: Size) => void>();
let sizeObserver: ResizeObserver | undefined;
function observeDeviceSize(el: Element, onSize: (size: Size) => void): () => void {
  sizeObserver ??= new ResizeObserver((entries) => {
    const dpr = window.devicePixelRatio;
    for (const entry of entries) {
      const device = entry.devicePixelContentBoxSize?.[0];
      sizeCallbacks.get(entry.target)?.([
        Math.round(device?.inlineSize ?? entry.contentRect.width * dpr),
        Math.round(device?.blockSize ?? entry.contentRect.height * dpr),
      ]);
    }
  });
  sizeCallbacks.set(el, onSize);
  try {
    sizeObserver.observe(el, { box: 'device-pixel-content-box' });
  } catch {
    sizeObserver.observe(el); // engines without device-pixel boxes: CSS px × the pixel ratio
  }
  return () => {
    sizeCallbacks.delete(el);
    sizeObserver?.unobserve(el);
  };
}

/** The card's size in device pixels: the first measure at once, later ones once a resize has settled. */
function useDeviceSize(enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>([0, 0]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    let timer = 0;
    let first = true;
    const stop = observeDeviceSize(el, (next) => {
      window.clearTimeout(timer);
      const apply = () => setSize((s) => (s[0] === next[0] && s[1] === next[1] ? s : next));
      if (first) {
        first = false;
        apply();
      } else timer = window.setTimeout(apply, 150);
    });
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [enabled]);
  return [ref, size] as const;
}

/**
 * The last image each printing loaded, by its base url and border: a card that mounts again (a new copy in a stack, a
 * card moved to another zone) shows it at once while its own size is measured and loads, instead of its typeset
 * fallback and a fade.
 */
const lastLoaded = new Map<string, string>();
/** printings remembered: about a few games' worth (a deck editor search can show thousands) */
const LAST_LOADED_MAX = 2000;

/**
 * A card image with a typeset fallback (shown while loading or when Scryfall has no art), so the table
 * never shows broken images.
 */
export const CardImage = memo(function CardImage({
  card,
  imageKey,
  version = 'normal',
  className,
  style,
  alt,
  lazy = false,
  displayWidth,
  borderless = false,
  fallback,
  shaped = false,
  priority: asked,
}: {
  card?: CardView | null;
  imageKey?: ImageKey;
  version?: ImageVersion;
  className?: string;
  style?: CSSProperties;
  alt?: string;
  /** only for long off-screen lists; table cards load eagerly so they never pop in late */
  lazy?: boolean;
  /**
   * CSS width the card is shown at. When set (full-card images only), the browser picks the smallest Scryfall
   * size that is sharp at this width and the screen's pixel density instead of always downloading `version`.
   */
  displayWidth?: number | string;
  /** crop the printed black border (≈4.7% of the width, 3.4% of the height) so the frame runs edge to edge */
  borderless?: boolean;
  /** shown instead of the typeset card while the art loads or when there is none */
  fallback?: ReactNode;
  /** a card's proportions and rounded corners (cardGeometry), for a card image sized by its width */
  shaped?: boolean;
  /**
   * The browser loads a few images at a time: "high" ones (the card you're looking at, your deck) go ahead of the
   * rest, "low" ones (search results) after; unset, the browser decides. One pointed at before it loaded is high.
   */
  priority?: 'high' | 'low';
}) {
  const [pointed, setPointed] = useState(false);
  const priority = pointed ? 'high' : asked;
  const key = imageKey ?? (card ? imageKeyOf(card) : null);
  const fullCard = version !== 'art_crop' && version !== 'small';
  const [box, boxSize] = useDeviceSize(fullCard && key !== null);
  const measured = boxSize[0] > 0 && boxSize[1] > 0;
  const sized = fullCard && measured && boxSize[0] <= SIZED_MAX;
  // full cards wait for their measure (one frame) so they never load a size they won't show
  // the bridge, too, serves a high-priority image ahead of the others (its Scryfall lookups go first)
  const urgent = priority === 'high' ? '&priority=high' : '';
  const src =
    !key || (fullCard && !measured)
      ? null
      : (sized ? sizedUrl(key, version, boxSize, borderless) : imageUrl(key, version)) + urgent;
  const srcSet = key && !sized && displayWidth != null && fullCard ? srcSetOf(key, urgent) : undefined;
  const sizes =
    displayWidth == null ? undefined : typeof displayWidth === 'number' ? `${displayWidth}px` : displayWidth;
  const id = key ? imageUrl(key, version) : null;
  // state is tied to the src so a changed face (transform, morph) shows its fallback until the new art arrives;
  // the same card at a new size keeps showing the old size until the new one is ready
  const [result, setResult] = useState<{ src: string; id: string | null; ok: boolean } | null>(null);
  const state = result?.src === src ? (result.ok ? 'ok' : 'error') : 'loading';
  const known = id ? `${id}|${borderless}` : null;
  const previous =
    state === 'loading'
      ? (result?.ok && result.id === id ? result.src : known && lastLoaded.get(known)) || null
      : null;
  const shownOk = state === 'ok' || previous !== null;
  const positioned = /(^|\s)(absolute|fixed)(\s|$)/.test(className ?? '');
  const imageClass = (visible: boolean, resampled: boolean) =>
    clsx(
      'absolute object-cover',
      // a resampled card is cut to its box already; a scan as it is drops its border by overflowing the box
      resampled || !borderless ? 'inset-0 size-full' : '-top-[3.5%] -left-[5%] h-[107%] w-[110%] max-w-none',
      visible ? 'opacity-100' : 'opacity-0',
    );
  return (
    <div
      ref={box}
      className={clsx(!positioned && 'relative', 'overflow-hidden bg-bg-3', shaped && CARD_SHAPE, className)}
      style={style}
      // the card the player points at is the one they want to see: still loading, it goes ahead of the others
      onPointerEnter={!shownOk && priority !== 'high' ? () => setPointed(true) : undefined}
    >
      {!shownOk
        ? (fallback ?? (card ? <CardFallback card={card} compact={version === 'art_crop'} /> : null))
        : null}
      {previous ? (
        <img
          key={previous}
          src={previous}
          alt=""
          draggable={false}
          className={imageClass(true, isSized(previous))}
        />
      ) : null}
      {src ? (
        <img
          key={src}
          src={src}
          srcSet={srcSet}
          sizes={srcSet ? sizes : undefined}
          alt={alt ?? key?.name ?? ''}
          draggable={false}
          loading={lazy ? 'lazy' : 'eager'}
          fetchPriority={priority ?? 'auto'}
          ref={cancelWhenGone}
          decoding="async"
          onLoad={() => {
            if (known) {
              if (lastLoaded.size >= LAST_LOADED_MAX) lastLoaded.clear();
              lastLoaded.set(known, src);
            }
            setResult({ src, id, ok: true });
          }}
          onError={() => setResult({ src, id, ok: false })}
          className={clsx(
            imageClass(state === 'ok', sized),
            // the first image fades in; a new size of the same card swaps in at once
            !previous && 'transition-opacity duration-300',
          )}
        />
      ) : null}
    </div>
  );
});

/**
 * An image removed before it loaded (scrolled past, its card gone) gives up its download, so it doesn't hold one of
 * the browser's few connections that the images still shown are waiting for.
 */
function cancelWhenGone(img: HTMLImageElement | null) {
  return () => {
    // after the commit, and only when it really left the page (development's strict mode re-attaches it)
    queueMicrotask(() => {
      if (img && !img.isConnected && !img.complete) {
        img.removeAttribute('srcset');
        img.src = 'data:,';
      }
    });
  };
}

const FRAME_TINT: Record<string, string> = {
  W: 'from-mtg-w/30',
  U: 'from-mtg-u/35',
  B: 'from-mtg-b/35',
  R: 'from-mtg-r/35',
  G: 'from-mtg-g/35',
  M: 'from-mtg-gold/35',
  C: 'from-mtg-c/25',
};

function frameKey(card: CardView): string {
  const c = card.frameColor ?? card.color;
  if (!c) return 'C';
  const colors = colorLetters(c);
  if (colors.length > 1) return 'M';
  return colors[0] ?? 'W';
}

/** Typeset card used before art loads and for cards without images. */
function CardFallback({ card, compact }: { card: CardView; compact?: boolean }) {
  const typeLine = useTypeLine(card);
  return (
    <div
      className={clsx(
        'absolute inset-0 flex flex-col bg-gradient-to-b to-bg-2 p-[6%] text-left text-fg',
        FRAME_TINT[frameKey(card)],
      )}
    >
      {/* the name (up to two lines), art and type line keep their room; the rules take what is left and fade out
        at the foot rather than pushing the type line out of sight */}
      <div className="flex shrink-0 items-start justify-between gap-1">
        <span className="line-clamp-2 font-display text-[clamp(7px,0.9em,13px)] leading-tight font-semibold">
          {card.displayName || card.name}
        </span>
        {!compact ? (
          <ManaCost cost={card.manaCostLeftStr} size="sm" className="text-[clamp(6px,0.75em,12px)]" />
        ) : null}
      </div>
      {!compact ? (
        <>
          <div className="mt-[6%] h-[34%] shrink-0 rounded-[3px] bg-black/25" />
          <div className="mt-[4%] shrink-0 truncate text-[clamp(6px,0.7em,11px)] text-fg-2">{typeLine}</div>
          <div className="mt-[3%] min-h-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_bottom,black_80%,transparent)] text-[clamp(6px,0.66em,11px)] leading-snug text-fg-2">
            {(card.rules ?? []).slice(0, 4).map((rule, i) => (
              <p key={i}>
                <RichText text={rule} self={card.displayName || card.name} />
              </p>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
