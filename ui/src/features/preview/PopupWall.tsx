/**
 * Every stop of the match tour on one page: each as a live, scaled-down copy of its preview (an iframe, so each has
 * the app to itself), grouped as the tour is. Only the cells near the screen run; the rest start as they scroll in
 * and stop again as they scroll away, so the page stays light however long it is. A cell opens its preview full
 * size.
 */
import { useEffect, useRef, useState } from 'react';
import { MATCH_TOUR } from './tourStops';

/** the size every preview is drawn at before it is scaled into its cell */
const FRAME_W = 1600;
const FRAME_H = 1000;

export function PopupWall() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-[1800px] flex-col gap-8 p-8">
        <div>
          <h1 className="font-display text-2xl font-semibold text-fg">
            Every choice, popup and message in a match
          </h1>
          <p className="mt-1 text-sm text-fg-2">
            Live previews; click one to open it full size, where it answers to the mouse and keys. The list
            with step-through is at{' '}
            <a href="#/preview/match" className="text-accent hover:underline">
              #/preview/match
            </a>
            .
          </p>
        </div>
        {MATCH_TOUR.map((g) => (
          <section key={g.group} className="flex flex-col gap-3">
            <h2 className="text-xs font-semibold tracking-wide text-fg-muted uppercase">{g.group}</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(640px,1fr))] gap-4">
              {g.stops.map(([key, label]) => (
                <Cell key={key} screen={key} label={label} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}

function Cell({ screen, label }: { screen: string; label: string }) {
  const box = useRef<HTMLAnchorElement>(null);
  const [near, setNear] = useState(false);
  const [scale, setScale] = useState(0.3);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const seen = new IntersectionObserver(([entry]) => setNear(!!entry?.isIntersecting), {
      rootMargin: '400px 0px',
    });
    const sized = new ResizeObserver(() => setScale(el.clientWidth / FRAME_W));
    seen.observe(el);
    sized.observe(el);
    return () => {
      seen.disconnect();
      sized.disconnect();
    };
  }, []);
  return (
    <figure className="flex flex-col gap-1.5">
      <a
        ref={box}
        href={`#/preview/${screen}`}
        className="relative block aspect-[16/10] overflow-hidden rounded-md bg-bg-1 ring-1 ring-line hover:ring-accent/60"
      >
        {near ? (
          <iframe
            src={`#/preview/${screen}`}
            title={label}
            tabIndex={-1}
            // a picture of the stop: clicks go to the cell, which opens it
            className="pointer-events-none absolute top-0 left-0 origin-top-left border-0"
            style={{ width: FRAME_W, height: FRAME_H, transform: `scale(${scale})` }}
          />
        ) : null}
      </a>
      <figcaption className="text-xs text-fg-2">{label}</figcaption>
    </figure>
  );
}
