/**
 * The draft (DraftPanel, docs/spec/client-behavior.md §6): the packs and the pick, the countdown, the players
 * around the table, the booster (click marks the card the server takes if time runs out, double-click picks it),
 * a large view of the card under the pointer, and the picks so far, sorted and piled like the deck editor. A picked
 * card can be hidden: it then starts the deck building in the sideboard.
 */
import clsx from 'clsx';
import { ArrowLeft, ArrowRight, Check, EyeOff, LayoutGrid, List, LogOut, Sparkles } from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DraftPickSuggest, SimpleCardView } from '@/bridge/types';
import { CARD_ROUNDED, cardHeight } from '@/components/mtg/cardGeometry';
import { CardImage } from '@/components/mtg/CardImage';
import { CardPiles } from '@/components/mtg/CardPiles';
import { SortDirection } from '@/features/deckeditor/ToolbarControls';
import { pileSummary, rarityName, SORT_BY, sortIntoPiles, type SortBy } from '@/components/mtg/cardSort';
import { ManaCost } from '@/components/mtg/RichText';
import { cardFromSimple } from '@/components/mtg/simpleCard';
import { tableClass } from '@/components/ui/classes';
import { CountdownPill } from '@/components/ui/CountdownPill';
import { ContextItem, ContextMenu } from '@/components/ui/menu';
import {
  Button,
  ConfirmDialog,
  Kbd,
  SectionTitle,
  Segmented,
  Select,
  Switch,
  Th,
  Tooltip,
} from '@/components/ui/primitives';
import { plural } from '@/lib/text';
import { timeLeft } from '@/lib/time';
import { useNow } from '@/lib/useNow';
import { useApp } from '@/state/app';
import { lookupPrinting, useCatalog, useCatalogReady, type CatalogCard } from '@/state/catalog';
import { usePrefs } from '@/state/prefs';
import { matches, shortcutOf, useHotkeysShown } from '@/state/hotkeys';
import { useCountdownSound } from '@/state/sounds';
import { hideCard, markCard, pickCard, quitDraft, showHidden, useDrafts, type Draft } from './draft-store';
import { CardPreview } from '../deckeditor/CardDetails';
import { fitBooster } from './fitBooster';

const printingOf = (card: SimpleCardView): CatalogCard | undefined =>
  lookupPrinting(card.expansionSetCode, card.cardNumber);

export function DraftScreen({ draftId }: { draftId: string }) {
  const draft = useDrafts((s) => s.drafts[draftId]);
  useCatalogReady();
  const [hovered, setHovered] = useState<SimpleCardView | null>(null);
  const [confirm, setConfirm] = useState(false);
  // F9 (Preferences → Hotkeys): show all hidden cards (WHEN_IN_FOCUSED_WINDOW)
  useHotkeysShown(); // the keys shown follow Preferences
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (!matches('draftShowHidden', e)) return;
      e.preventDefault();
      showHidden(draftId);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [draftId]);

  if (!draft) {
    return (
      <div className="flex h-full items-center justify-center bg-bg-0 text-sm text-fg-muted">
        Opening the draft…
      </div>
    );
  }
  return (
    <div className="flex h-full flex-col bg-bg-0">
      <DraftTopBar draft={draft} onQuit={() => setConfirm(true)} />
      <div className="flex min-h-0 flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          <Booster draft={draft} onHover={setHovered} />
          <Picks draft={draft} onHover={setHovered} />
        </div>
        {/* the preview on top (as in the deck editor), scrolling when its text runs long; the seats stay put at
          the foot, so pointing at a card never moves them */}
        <aside className="flex w-80 shrink-0 flex-col border-l border-line bg-bg-1">
          <div className="min-h-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto p-4">
            <CardPreview
              view={hovered ? cardFromSimple(hovered) : null}
              emptyText="Point at a card to see it here."
              displayWidth={288}
            />
          </div>
          <div className="shrink-0 border-t border-line p-4">
            <Seats draft={draft} />
          </div>
        </aside>
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Confirm quit tournament"
        body="Are you sure you want to quit the draft tournament?"
        cancel="No"
        action="Yes"
        onConfirm={() => void quitDraft(draftId).catch(() => undefined)}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ top bar */

/** the three packs (or "Random Boosters"), done ones ticked; the pick; the countdown */
function DraftTopBar({ draft, onQuit }: { draft: Draft; onQuit: () => void }) {
  const view = draft.view;
  const packs =
    view && view.setNames.length === 3
      ? [0, 1, 2].map((i) => boosterInfo(view.setNames, view.setCodes, view.isCube, i))
      : ['Random Boosters', 'Random Boosters', 'Random Boosters'];
  return (
    <header className="flex h-12 shrink-0 items-center gap-4 border-b border-line bg-bg-1 px-4">
      <h1 className="font-display text-base font-semibold tracking-wide text-fg">Booster draft</h1>
      <span aria-hidden className="h-4 w-px bg-line" />
      <ol className="flex min-w-0 items-center gap-1.5">
        {packs.map((info, i) => {
          const done = draft.packNo > i + 1;
          const current = draft.packNo === i + 1;
          return (
            <li
              key={i}
              className={clsx(
                'flex h-7 min-w-0 items-center gap-1.5 rounded-sm px-2 text-xs',
                current ? 'bg-accent/12 text-fg' : 'text-fg-muted',
              )}
            >
              <span className="font-semibold">Pack {i + 1}</span>
              <span className="max-w-48 truncate">{info}</span>
              {done ? <Check className="size-3.5 text-success" aria-label="done" /> : null}
            </li>
          );
        })}
      </ol>
      <div className="ml-auto flex shrink-0 items-center gap-4">
        <span className="tabular text-sm text-fg-2">
          {draft.pickNo ? (
            <>
              Pick <span className="font-semibold text-fg">{draft.pickNo}</span>
            </>
          ) : null}
        </span>
        <Countdown draft={draft} />
        {/* pulled in by its own padding, so it sits as far from the clock as the clock from the pick */}
        <Button variant="ghost" size="sm" className="-ml-2.5" onClick={onQuit}>
          <LogOut className="size-3.5" /> Quit tournament
        </Button>
      </div>
    </header>
  );
}

/** DraftView.getBoosterInfo: a cube's name, else "<CODE> - <Name>" */
function boosterInfo(names: string[], codes: string[], cube: boolean, i: number): string {
  if (i >= names.length || names.length !== codes.length) return 'error';
  return cube ? names[i]! : `${codes[i]} - ${names[i]}`;
}

/** MM:SS, orange from 30 s, red from 10 s; no limit says so */
function Countdown({ draft }: { draft: Draft }) {
  const running = draft.timeout > 0;
  const now = useNow(1000, running, draft.timeoutAt);
  const waiting = draft.timeoutPickNo == null;
  const left = timeLeft(draft, now);
  useCountdownSound(left, 6, running && draft.booster.length > 0); // DraftPanel.setTimeout
  return (
    <CountdownPill
      left={left}
      warnAt={30}
      idle={waiting ? 'Waiting' : !running ? 'No limit' : null}
      tooltip={waiting ? 'The draft has not started' : 'Time left for this pick'}
    />
  );
}

/* ------------------------------------------------------------------ booster */

function Booster({ draft, onHover }: { draft: Draft; onHover: (card: SimpleCardView | null) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 900, height: 500 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const n = draft.booster.length;
  const { cols, card } = fitBooster(n, size.width, size.height);
  const suggests = useMemo(
    () => new Map(draft.suggests.map((s) => [s.cardId, s] as const)),
    [draft.suggests],
  );
  return (
    <section className="flex min-h-0 flex-[3] flex-col px-5 pt-4 pb-3">
      <div className="mb-3 flex items-baseline gap-3">
        <h2 className="font-display text-lg font-semibold tracking-wide text-fg">{draft.message}</h2>
        {n ? (
          <span className="text-xs text-fg-muted">
            {plural(n, 'card')} · click to mark, double-click to pick
          </span>
        ) : null}
      </div>
      <div ref={box} className="min-h-0 flex-1">
        {n ? (
          <div
            className="grid justify-center gap-2.5"
            style={{ gridTemplateColumns: `repeat(${cols}, ${card}px)` }}
          >
            {draft.booster.map((c) => (
              <BoosterCard
                key={c.id}
                card={c}
                width={card}
                marked={draft.marked === c.id}
                suggest={suggests.get(c.id)}
                onHover={onHover}
                onMark={() => markCard(draft.draftId, c.id)}
                onPick={() => void pickCard(draft.draftId, c.id)}
              />
            ))}
          </div>
        ) : (
          <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-line text-sm text-fg-muted">
            {draft.view
              ? 'The next booster comes when your neighbour has picked.'
              : 'Waiting for every player to join.'}
          </div>
        )}
      </div>
    </section>
  );
}

function BoosterCard({
  card,
  width,
  marked,
  suggest,
  onHover,
  onMark,
  onPick,
}: {
  card: SimpleCardView;
  width: number;
  marked: boolean;
  suggest: DraftPickSuggest | undefined;
  onHover: (card: SimpleCardView | null) => void;
  onMark: () => void;
  onPick: () => void;
}) {
  const view = cardFromSimple(card);
  return (
    <button
      type="button"
      aria-label={view.name || 'Card'}
      aria-pressed={marked}
      onClick={onMark}
      onDoubleClick={onPick}
      onContextMenu={(e) => {
        // a right click marks too (MageActionCallback fires for either button)
        e.preventDefault();
        onMark();
      }}
      onMouseEnter={() => onHover(card)}
      className={clsx(
        'relative transition-[transform,box-shadow] duration-150 hover:-translate-y-1 focus-visible:outline-none',
        CARD_ROUNDED,
        marked
          ? 'shadow-[0_0_0_3px_var(--color-accent),0_8px_24px_rgba(0,0,0,0.5)]'
          : 'shadow-card hover:shadow-[0_0_0_1px_var(--color-line-strong),0_8px_24px_rgba(0,0,0,0.5)] focus-visible:shadow-[0_0_0_2px_var(--color-accent)]',
      )}
      style={{ width, height: cardHeight(width) }}
    >
      <CardImage card={view} displayWidth={width} shaped className="size-full" />
      {suggest ? (
        <Tooltip content={`Suggested pick #${suggest.rank} by ${suggest.source}: ${suggest.info}`}>
          <span className="absolute -top-2.5 -left-2.5 flex h-6 min-w-6 items-center justify-center gap-0.5 rounded-full bg-bg-0/90 px-1.5 text-xs font-semibold text-accent shadow-[0_0_0_1px_var(--color-accent)]">
            <Sparkles className="size-3" aria-hidden />
            {suggest.rank}
          </span>
        </Tooltip>
      ) : null}
      {marked ? (
        <span className="absolute bottom-[4%] left-1/2 -translate-x-1/2 rounded-full bg-accent px-2 py-0.5 text-2xs font-semibold tracking-[0.06em] text-on-accent uppercase">
          Marked
        </span>
      ) : null}
    </button>
  );
}

/* ------------------------------------------------------------------ picks */

const PICK_WIDTH = 112;

function Picks({ draft, onHover }: { draft: Draft; onHover: (card: SimpleCardView | null) => void }) {
  const sortBy = usePrefs((s) => s.draftSortBy);
  const piles = usePrefs((s) => s.draftPilesToggle);
  const ascending = usePrefs((s) => s.draftSortAscending ?? true);
  const mode = usePrefs((s) => s.draftView);
  const set = usePrefs((s) => s.set);
  useCatalog((s) => s.status); // re-sort once the names arrive
  const [menuCard, setMenuCard] = useState<string | null>(null);
  const byId = useMemo(() => new Map(draft.picks.map((c) => [c.id, c] as const)), [draft.picks]);
  const shown = draft.shown.map((id) => byId.get(id)).filter((c): c is SimpleCardView => Boolean(c));
  const sorted = sortIntoPiles(shown, printingOf, sortBy, true, !ascending);

  return (
    <section className="flex min-h-0 flex-[2] flex-col border-t border-line bg-bg-1/40 [--pane-bg:color-mix(in_srgb,var(--color-bg-1)_40%,var(--color-bg-0))]">
      <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-5 pt-3 pb-2">
        <h2 className="flex items-baseline gap-2">
          <span className="font-display text-base font-semibold tracking-wide text-fg">Picks</span>
          <span className="tabular text-sm text-fg-muted">
            {pileSummary(shown.length, shown.map(printingOf))}
          </span>
        </h2>
        {draft.hidden.length ? (
          <Button variant="ghost" size="sm" onClick={() => showHidden(draft.draftId)}>
            <EyeOff className="size-3.5" /> {draft.hidden.length} hidden · Show all{' '}
            {shortcutOf('draftShowHidden') ? <Kbd>{shortcutOf('draftShowHidden')}</Kbd> : null}
          </Button>
        ) : null}
        <div className="ml-auto flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-fg-muted">
            Sort
            <div className="w-36">
              <Select<SortBy>
                value={sortBy}
                onChange={(v) => set('draftSortBy', v)}
                options={SORT_BY.map((v) => ({ value: v, label: v }))}
                disabled={mode === 'listView'}
                disabledReason="Switch to the card view to change the sort"
                ariaLabel="Sort picks by"
              />
            </div>
          </label>
          <SortDirection
            descending={!ascending}
            onChange={(d) => set('draftSortAscending', !d)}
            disabled={mode === 'listView'}
            disabledReason="Switch to the card view to change the sort"
            className="size-9 shadow-[inset_0_0_0_1px_var(--color-line-strong)]"
          />
          <label className="flex items-center gap-2 text-xs text-fg-muted">
            Piles
            <Switch
              checked={piles}
              onChange={(v) => set('draftPilesToggle', v)}
              disabled={mode === 'listView'}
              disabledReason="Piles show only in the card view"
              ariaLabel="Piles"
            />
          </label>
          <Segmented
            size="sm"
            value={mode}
            onChange={(v) => set('draftView', v)}
            options={[
              { value: 'cardView', label: <LayoutGrid className="size-3.5" aria-label="Cards" /> },
              { value: 'listView', label: <List className="size-3.5" aria-label="List" /> },
            ]}
          />
        </div>
      </div>
      <ContextMenu
        trigger={
          <div
            className="min-h-0 flex-1 overflow-auto px-5 pb-4"
            onContextMenu={() => setMenuCard(null)}
            onMouseLeave={() => onHover(null)}
          >
            {mode === 'cardView' ? (
              <CardPiles
                piles={sorted}
                stacked={piles}
                keyOf={(c) => c.id}
                cardWidth={PICK_WIDTH}
                empty={<p className="py-6 text-sm text-fg-muted">Your picks show here.</p>}
                renderCard={(c) => (
                  <div
                    className={clsx('size-full shadow-card', CARD_ROUNDED)}
                    onMouseEnter={() => onHover(c)}
                    onContextMenu={(e) => {
                      e.stopPropagation();
                      setMenuCard(c.id);
                    }}
                  >
                    <CardImage
                      card={cardFromSimple(c)}
                      displayWidth={PICK_WIDTH}
                      shaped
                      className="size-full"
                    />
                  </div>
                )}
              />
            ) : (
              <PickList cards={sorted.flatMap((p) => p.cards)} onHover={onHover} onMenu={setMenuCard} />
            )}
          </div>
        }
      >
        {menuCard ? (
          <ContextItem
            icon={<EyeOff className="size-3.5" />}
            onSelect={() => hideCard(draft.draftId, menuCard)}
          >
            Hide this card
          </ContextItem>
        ) : (
          <ContextItem
            shortcut={shortcutOf('draftShowHidden')}
            disabled={!draft.hidden.length}
            reason="No cards are hidden"
            onSelect={() => showHidden(draft.draftId)}
          >
            Show all hidden cards
          </ContextItem>
        )}
      </ContextMenu>
    </section>
  );
}

function PickList({
  cards,
  onHover,
  onMenu,
}: {
  cards: SimpleCardView[];
  onHover: (card: SimpleCardView | null) => void;
  onMenu: (id: string) => void;
}) {
  if (!cards.length) return <p className="py-6 text-sm text-fg-muted">Your picks show here.</p>;
  return (
    <table className={tableClass}>
      <colgroup>
        <col className="w-[30%]" />
        <col className="w-32" />
        <col />
        <col className="w-24" />
        <col className="w-20" />
      </colgroup>
      <thead>
        <tr>
          {['Name', 'Cost', 'Type', 'Rarity', 'Set'].map((h) => (
            <Th key={h} className="py-1.5">
              {h}
            </Th>
          ))}
        </tr>
      </thead>
      <tbody>
        {cards.map((c) => {
          const p = printingOf(c);
          return (
            <tr
              key={c.id}
              className="hover:bg-white/[0.03] [&>td]:border-b [&>td]:border-line/60"
              onMouseEnter={() => onHover(c)}
              onContextMenu={(e) => {
                e.stopPropagation();
                onMenu(c.id);
              }}
            >
              <td className="truncate px-2.5 py-1.5 text-fg">{p?.name}</td>
              <td className="px-2.5 py-1.5">
                {p?.manaCost ? <ManaCost cost={[p.manaCost]} size="sm" /> : null}
              </td>
              <td className="truncate px-2.5 py-1.5">
                {[...(p?.supertypes ?? []), ...(p?.types ?? [])].join(' ')}
                {p?.subtypes.length ? ` — ${p.subtypes.join(' ')}` : ''}
              </td>
              <td className="px-2.5 py-1.5">{rarityName(p?.rarity)}</td>
              <td className="px-2.5 py-1.5 text-fg-muted">{c.expansionSetCode}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/* ------------------------------------------------------------------ side */

/** the players in seat order; packs 1 and 3 pass left, pack 2 right */
function Seats({ draft }: { draft: Draft }) {
  const me = useApp((s) => s.username);
  const players = draft.view?.players ?? [];
  const left = draft.packNo % 2 === 1;
  const Arrow = left ? ArrowLeft : ArrowRight;
  if (!players.length) return null;
  return (
    <div>
      <SectionTitle as="div" className="mb-2 flex items-center justify-between">
        <span>Table · {players.length}</span>
        <span className="flex items-center gap-1 tracking-normal normal-case">
          <Arrow className="size-3" aria-hidden /> Passing {left ? 'left' : 'right'}
        </span>
      </SectionTitle>
      <ol className="flex flex-col gap-0.5">
        {players.map((name, i) => (
          <li
            key={`${name}-${i}`}
            className={clsx(
              'flex h-7 items-center gap-2 rounded-sm px-2 text-[13px]',
              name === me ? 'bg-accent/10 font-semibold text-accent' : 'text-fg-2',
            )}
          >
            <span className="tabular w-4 text-xs text-fg-muted">{i + 1}</span>
            <span className="truncate">{name}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
