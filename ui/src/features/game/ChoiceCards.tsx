/**
 * The side panel's temporary tab while the game asks you to pick among cards (a library search, cards to choose,
 * Fact or Fiction's piles, triggered abilities to order): laid out like the Zones tab, a title row, a search box,
 * then the cards. It opens itself when the choice comes and goes with it (SidePanel); the hand stays where it is.
 */
import { useState } from 'react';
import type { AbilityView, CardView } from '@/bridge/types';
import { plainText } from '@/components/mtg/RichText';
import { Tooltip } from '@/components/ui/primitives';
import { countChip } from '@/components/ui/menu';
import { SearchHeaderRow } from '@/components/ui/SearchField';
import type { GameSession } from '@/state/games';
import { TriggerOrderMenu } from './ChoiceBanner';
import { choiceTab } from './choiceTab';
import { NO_MARKS } from './model';
import { ZoneCard } from './cards';

/** a card's own words, for the search: name, types and rules (an ability's text) */
const searchText = (card: CardView) =>
  [card.name, ...(card.cardTypes ?? []), ...(card.subTypes ?? []), ...(card.rules ?? [])]
    .join(' ')
    .toLowerCase();

export function ChoiceCardsView({ session }: { session: GameSession }) {
  const [query, setQuery] = useState('');
  const dialog = session.dialog;
  const tab = choiceTab(session);
  if (!tab || !dialog || (dialog.kind !== 'targetCards' && dialog.kind !== 'pile')) return null;
  const options = session.options ?? {};
  const possible = new Set((options.possibleTargets as string[] | undefined) ?? []);
  const chosen = new Set((options.chosenTargets as string[] | undefined) ?? []);
  const pickAbility = options.queryType === 'PICK_ABILITY';
  const q = query.trim().toLowerCase();

  const groups: { label: string | null; cards: CardView[] }[] =
    dialog.kind === 'pile'
      ? [
          { label: 'Pile 1', cards: Object.values(dialog.pile1 ?? {}) },
          { label: 'Pile 2', cards: Object.values(dialog.pile2 ?? {}) },
        ]
      : [{ label: null, cards: Object.values(dialog.cards ?? {}) }];
  const total = groups.reduce((n, g) => n + g.cards.length, 0);
  const title = dialog.kind === 'pile' ? 'Choose a pile' : plainText(dialog.message ?? tab.label);

  const tile = (card: CardView) => {
    // a triggered ability shows its source card (the ability's text on hover; right-click to always order it)
    const source = (card as AbilityView).sourceCard;
    const shown: CardView = source ? { ...source, id: card.id } : card;
    const marks = { ...NO_MARKS, choosable: possible.has(card.id), selected: chosen.has(card.id) };
    const view = <ZoneCard key={card.id} gameId={session.gameId} card={shown} marks={marks} width={84} />;
    return pickAbility ? (
      <TriggerOrderMenu key={card.id} gameId={session.gameId} ability={card as AbilityView} trigger={view} />
    ) : (
      view
    );
  };

  return (
    <div className="flex flex-col gap-2">
      {/* the Zones tab's picker row, naming what is asked instead of offering a choice of zones */}
      <SearchHeaderRow
        header={
          <div className="flex h-9 items-center gap-2 overflow-hidden rounded-lg px-2.5 text-[13px] font-medium text-fg shadow-[inset_0_0_0_1px_rgb(226_179_86/0.6)]">
            <tab.Icon className="size-4 shrink-0 text-accent" />
            <Tooltip content={title} whenTruncated>
              <span className="min-w-0 flex-1 truncate">{title}</span>
            </Tooltip>
            <span className={countChip}>{total}</span>
          </div>
        }
        iconLabel={title}
        query={query}
        onQuery={setQuery}
        label={`Search ${title}`}
      />
      {groups.map((g, i) => {
        const cards = q ? g.cards.filter((c) => searchText(c).includes(q)) : g.cards;
        return (
          <section key={g.label ?? i} className="flex flex-col gap-1.5">
            {dialog.kind === 'pile' ? (
              // the pile's name and how many cards it holds (in the header's chip), then a rule
              <h3 className="flex items-center gap-2 px-0.5 text-[11px] font-semibold tracking-wide text-fg-2 uppercase">
                {g.label}
                <span className={countChip}>{g.cards.length}</span>
                <span className="h-px flex-1 bg-line" />
              </h3>
            ) : g.label ? (
              <h3 className="px-0.5 text-[11px] font-semibold tracking-wide text-fg-2 uppercase">
                {g.label}
              </h3>
            ) : null}
            {cards.length ? (
              <div className="grid grid-cols-3 gap-1.5">{cards.map(tile)}</div>
            ) : (
              <p className="px-1 py-4 text-center text-xs text-fg-muted">
                {q ? 'No cards match.' : 'Empty.'}
              </p>
            )}
          </section>
        );
      })}
    </div>
  );
}
