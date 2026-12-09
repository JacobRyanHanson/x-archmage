/**
 * Card hints (CardHintsHelperDialog): the hint lines the engine adds below a card's rules (after its
 * "<br/><hintstart/>" marker), e.g. "Cards in graveyard: 5", gathered from your hand, helper emblems, the stack and
 * every player's battlefield, command zone, graveyard and exile. Filtered by player and words, grouped by hint
 * (which cards share it) or by card. Shown in the side panel's Hints tab, refreshed with each GameView.
 */
import { Fragment, useMemo, useState } from 'react';
import type { CardView, GameView, PlayerView } from '@/bridge/types';
import { RichText } from '@/components/mtg/RichText';
import { Segmented, Select } from '@/components/ui/primitives';
import { SearchField } from '@/components/ui/SearchField';
import { usePrefs } from '@/state/prefs';
import { tintFor } from './PlayerPlate';
import { useTable } from './table-store';

const HINT_START_MARK = '<br/><hintstart/>';
const ALL = '\u0000all';
/** cards listed after a hint before "and N other" (MAX_CARD_IDS_PER_HINT) */
const MAX_CARDS_PER_HINT = 3;

export interface CardHint {
  player: PlayerView | null;
  zone: string;
  card: CardView;
  hints: string[];
  search: string;
}

function parseHints(rules: string[] | null | undefined): string[] | null {
  const at = (rules ?? []).indexOf(HINT_START_MARK);
  return at < 0 ? null : rules!.slice(at + 1);
}

/** loadHints: every card with hints, in the old order (hand, helpers, stack, then each player's zones) */
function collectHints(game: GameView): CardHint[] {
  const me = game.players.find((p) => p.controlled) ?? null;
  const out: CardHint[] = [];
  const add = (player: PlayerView | null, zone: string, card: CardView) => {
    const hints = parseHints(card.rules);
    if (!hints) return;
    out.push({
      player,
      zone,
      card,
      hints,
      search: `${player?.name ?? ''}@${zone}@${card.name}@${card.id}@${hints.join('@')}`.toLowerCase(),
    });
  };
  for (const c of Object.values(game.myHand ?? {})) add(me, 'hand', c);
  for (const c of Object.values(game.myHelperEmblems ?? {})) add(me, 'xmage', c);
  for (const c of Object.values(game.stack ?? {})) add(me, 'stack', c);
  for (const p of game.players) {
    for (const c of Object.values(p.battlefield ?? {})) add(p, 'battlefield', c as CardView);
    for (const o of p.commandList ?? []) if ((o as { rules?: unknown }).rules) add(p, 'command', o as never);
    for (const c of Object.values(p.graveyard ?? {})) add(p, 'graveyard', c);
    for (const c of Object.values(p.exile ?? {})) add(p, 'exile', c);
  }
  return out;
}

/** consecutive runs of the same player (and zone), cards by name inside (prepareGroupByPlayerAndZones) */
function runs(hints: CardHint[], byZone: boolean): CardHint[][] {
  const out: CardHint[][] = [];
  let last: string | null = null;
  for (const h of hints) {
    const key = `${h.player?.name ?? ''}@${byZone ? h.zone : ''}`;
    if (key !== last) out.push([]);
    last = key;
    out.at(-1)!.push(h);
  }
  return out.map((group) => group.sort((a, b) => a.card.name.localeCompare(b.card.name)));
}

export function CardHintsView({ game }: { game: GameView }) {
  const [filter, setFilter] = useState(ALL);
  const [group, setGroup] = useState<'hints' | 'cards'>('hints');
  const [query, setQuery] = useState('');
  const all = useMemo(() => collectHints(game), [game]);

  // you first, then the others (setGameData's filter list)
  const players = [...game.players.filter((p) => p.controlled), ...game.players.filter((p) => !p.controlled)];
  const words = query.toLowerCase().trim().split(' ').filter(Boolean);
  const shown = all.filter(
    (h) =>
      (filter === ALL || h.player?.name === filter) &&
      (!words.length || words.some((w) => h.search.includes(w))),
  );

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5">
        <Select
          value={filter}
          onChange={setFilter}
          options={[
            { value: ALL, label: 'All players' },
            ...players.map((p) => ({ value: p.name, label: p.name })),
          ]}
          ariaLabel="Show hints of"
          className="h-8 min-w-0 flex-1 px-2.5 text-xs"
        />
        <Segmented
          size="sm"
          value={group}
          onChange={setGroup}
          options={[
            { value: 'hints', label: 'Hints' },
            { value: 'cards', label: 'Cards' },
          ]}
        />
      </div>
      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Filter by player, card, id or hint"
        label="Filter hints"
      />
      {shown.length ? (
        <div className="flex flex-col gap-3 px-0.5 text-[12.5px] leading-relaxed text-fg-2">
          {runs(shown, group === 'cards').map((run) => (
            <section key={`${run[0]!.player?.name}@${group === 'cards' ? run[0]!.zone : ''}`}>
              <h4 className="mb-0.5 font-semibold">
                <PlayerName player={run[0]!.player} />
                {group === 'cards' ? <span className="text-fg-muted"> · {run[0]!.zone}</span> : null}
              </h4>
              {group === 'hints' ? <ByHint run={run} /> : <ByCard run={run} />}
            </section>
          ))}
        </div>
      ) : (
        <p className="px-1 py-6 text-center text-xs text-fg-muted">
          {all.length ? 'No hints match.' : 'No card hints in this game yet.'}
        </p>
      )}
    </div>
  );
}

function PlayerName({ player }: { player: PlayerView | null }) {
  const mine = usePrefs((s) => s.myColor);
  if (!player) return <span>watcher</span>;
  return <span style={{ color: player.controlled ? mine : tintFor(player.name) }}>{player.name}</span>;
}

/** a card's short id, its name on hover in the inspector (the old card popup) */
function CardRef({ hint, label }: { hint: CardHint; label: 'id' | 'name' }) {
  const inspect = useTable((s) => s.inspect);
  return (
    <button
      type="button"
      onMouseEnter={() => inspect(hint.card)}
      onMouseLeave={() => inspect(null)}
      onFocus={() => inspect(hint.card)}
      onBlur={() => inspect(null)}
      className="cursor-help font-medium text-fg underline decoration-fg-muted/60 decoration-dotted underline-offset-2"
    >
      {label === 'id' ? `[${hint.card.id.slice(0, 3)}]` : hint.card.name}
    </button>
  );
}

/** each distinct hint (sorted), then the cards that have it */
function ByHint({ run }: { run: CardHint[] }) {
  const hints = [...new Set(run.flatMap((h) => h.hints))].sort();
  return (
    <ul>
      {hints.map((text) => {
        const cards = run
          .filter((h) => h.hints.includes(text))
          .sort((a, b) => a.card.id.localeCompare(b.card.id));
        return (
          <li key={text}>
            <RichText text={text} /> (
            {cards.slice(0, MAX_CARDS_PER_HINT).map((h, i) => (
              <Fragment key={h.card.id}>
                {i ? ', ' : ''}
                <CardRef hint={h} label="id" />
              </Fragment>
            ))}
            {cards.length > MAX_CARDS_PER_HINT ? ` and ${cards.length - MAX_CARDS_PER_HINT} other` : ''})
          </li>
        );
      })}
    </ul>
  );
}

/** each card, then each of its hints */
function ByCard({ run }: { run: CardHint[] }) {
  return (
    <ul>
      {run.flatMap((h) =>
        h.hints.map((text, i) => (
          <li key={`${h.card.id}:${i}`}>
            <CardRef hint={h} label="name" /> <span className="text-fg-muted">[{h.card.id.slice(0, 3)}]</span>
            : <RichText text={text} />
          </li>
        )),
      )}
    </ul>
  );
}
