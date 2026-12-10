/**
 * The match popup tour's controls: a small bar in the corner over every tour stop (back, next, where you are, and
 * the full list), and the stops that are a component rather than a fixture (the concede confirms, the error screen).
 */
import { isTypingTarget } from '@/components/ui/dom';
import { ChevronLeft, ChevronRight, List } from 'lucide-react';
import { useEffect } from 'react';
import { ConfirmDialog, Tooltip, WhyDisabled } from '@/components/ui/primitives';
import { MATCH_TOUR, TOUR_STOPS } from './tourStops';

const go = (key: string) => (location.hash = `#/preview/${key}`);

export function MatchTour({ screen }: { screen: string }) {
  const at = TOUR_STOPS.findIndex((s) => s.key === screen);
  const stop = TOUR_STOPS[at];

  useEffect(() => {
    if (at < 0) return;
    // [ and ] step through, wherever the focus is but a text field
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      if (e.key === ']' && at < TOUR_STOPS.length - 1) go(TOUR_STOPS[at + 1]!.key);
      if (e.key === '[' && at > 0) go(TOUR_STOPS[at - 1]!.key);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [at]);

  // not inside the one-page wall of popups (PopupWall), where each preview is a picture
  if (!stop || window.self !== window.top) return null;
  const step =
    'flex size-7 items-center justify-center rounded-md text-fg-2 hover:bg-white/10 hover:text-fg disabled:opacity-30';
  return (
    // above every dialog and menu, and clickable while a modal has the rest of the page
    <div
      className="fixed bottom-3 left-3 z-[1000] flex w-[400px] items-center gap-1 rounded-lg bg-bg-0/90 p-1 text-xs shadow-pop ring-1 ring-line-strong backdrop-blur"
      style={{ pointerEvents: 'auto' }}
    >
      <button type="button" className={step} aria-label="All popups" onClick={() => go('popups')}>
        <List className="size-4" />
      </button>
      <WhyDisabled reason="This is the first popup">
        <button
          type="button"
          className={step}
          aria-label="Previous popup"
          disabled={at === 0}
          onClick={() => go(TOUR_STOPS[at - 1]!.key)}
        >
          <ChevronLeft className="size-4" />
        </button>
      </WhyDisabled>
      {/* one width whatever the stop's name, so the arrows stay put while stepping */}
      <div className="min-w-0 flex-1 px-1.5">
        <div className="truncate text-2xs text-fg-muted">
          {stop.group} · {at + 1} of {TOUR_STOPS.length}
        </div>
        <Tooltip content={stop.label} whenTruncated>
          <div className="truncate font-medium text-fg">{stop.label}</div>
        </Tooltip>
      </div>
      <WhyDisabled reason="This is the last popup">
        <button
          type="button"
          className={step}
          aria-label="Next popup"
          disabled={at === TOUR_STOPS.length - 1}
          onClick={() => go(TOUR_STOPS[at + 1]!.key)}
        >
          <ChevronRight className="size-4" />
        </button>
      </WhyDisabled>
    </div>
  );
}

/** every stop, by group; each opens the table with that popup */
export function MatchTourIndex() {
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-2xl flex-col gap-6 p-10">
        <div>
          <h1 className="font-display text-2xl font-semibold text-fg">Every popup in a match</h1>
          <p className="mt-1 text-sm text-fg-2">
            Each opens the table with that popup up. Step through with the bar in the corner, or with [ and ].
          </p>
          <a
            href="#/preview/popups"
            className="mt-3 block rounded-md bg-accent/15 px-4 py-3 text-sm font-medium text-accent ring-1 ring-accent/40 hover:bg-accent/25"
          >
            See them all on one page
          </a>
        </div>
        <section className="flex flex-col gap-1">
          <h2 className="mb-1 text-xs font-semibold tracking-wide text-fg-muted uppercase">
            Player counters
          </h2>
          {[
            ['game-5p-crowded', 'Every counter and designation on every player — 5 players (small tags)'],
            ['game-3p-crowded', 'Every counter and designation on every player — 3 players'],
            ['game-5p-busy', 'Opponents with counters that still fit on one line (tall tiles)'],
            ['game-status', 'Two-player duel — every player status on the full plates'],
            ['game-left', 'A player who has left — said on their portrait'],
          ].map(([key, label]) => (
            <a
              key={key}
              href={`#/preview/${key}`}
              className="rounded-md bg-bg-2 px-4 py-2.5 text-sm text-fg hover:bg-bg-3"
            >
              {label}
            </a>
          ))}
        </section>
        {MATCH_TOUR.map((g) => (
          <section key={g.group} className="flex flex-col gap-1">
            <h2 className="mb-1 text-xs font-semibold tracking-wide text-fg-muted uppercase">{g.group}</h2>
            {g.stops.map(([key, label]) => (
              <a
                key={key}
                href={`#/preview/${key}`}
                className="rounded-md bg-bg-2 px-4 py-2.5 text-sm text-fg hover:bg-bg-3"
              >
                {label}
              </a>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}

/** the Game menu's concede confirms, as GameTopBar opens them */
export function TourConfirm({ screen }: { screen: string }) {
  const match = screen === 'pop-concede-match';
  return (
    <ConfirmDialog
      open
      onOpenChange={() => {}}
      title={match ? 'Concede the match?' : 'Concede this game?'}
      body={
        match ? 'You will leave and lose the whole match.' : 'You will lose this game. The match continues.'
      }
      brief
      action={match ? 'Concede match' : 'Concede game'}
      onConfirm={() => {}}
    />
  );
}

/** a screen that fails, so the error screen shows */
export function TourCrash(): never {
  throw new Error(
    "Cannot read properties of undefined (reading 'battlefield')\n    at PlayerPlate (PlayerPlate.tsx:212:31)\n    at GameTable (GameScreen.tsx:288:9)",
  );
}
