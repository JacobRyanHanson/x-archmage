/** The zones the Zones tab lists (see ZoneWindows): every one the player can look at, read from the game. */
import type { CardsView, GameView, SimpleCardView, SimpleCardsView } from '@/bridge/types';
import { cardFromSimple } from '@/components/mtg/simpleCard';
import type { StaleWindow } from './table-store';

export type ZoneKind =
  | 'graveyard'
  | 'exile'
  | 'sideboard'
  | 'library'
  | 'command'
  | 'named-exile'
  | 'revealed'
  | 'lookedAt'
  | 'companion'
  | 'hand';

/** cards that came as set and number only (looked-at cards, other players' hands): the card database fills in the
 rest, as the hand strip does */
const fromSimple = (cards: CardsView | SimpleCardsView) =>
  Object.fromEntries(
    Object.entries(cards).map(([id, card]) => [id, cardFromSimple(card as unknown as SimpleCardView)]),
  );
export const isEmpty = (cards: CardsView | null | undefined) => !Object.keys(cards ?? {}).length;

export interface ZoneOption {
  id: string;
  kind: ZoneKind;
  owner: string;
  zone: string;
  cards: CardsView;
}

/**
 * Every zone the player can look at, grouped by owner: graveyards, exiles, command zones, own sideboard, a
 * visible top of library, then named exile zones, what the game has revealed or let them look at, and companions.
 */
export function zoneOptions(
  game: GameView | null,
  windows: StaleWindow[],
  myId: string | null,
): ZoneOption[] {
  if (!game) return [];
  const out: ZoneOption[] = [];
  const add = (id: string, kind: ZoneKind, owner: string, zone: string, cards: CardsView | undefined) =>
    out.push({
      id,
      kind,
      owner,
      zone,
      cards: cards ?? {},
    });
  for (const p of game.players) {
    const own = (kind: ZoneKind, zone: string, cards: CardsView | undefined) =>
      add(`${kind}:${p.playerId}`, kind, p.name, zone, cards);
    own('graveyard', 'Graveyard', p.graveyard);
    own('exile', 'Exile', p.exile);
    if ((p.commandList ?? []).length)
      own(
        'command',
        'Command zone',
        Object.fromEntries(p.commandList.map((o) => [String(o.id), o as never])),
      );
    if (p.playerId === myId && !isEmpty(p.sideboard)) own('sideboard', 'Outside the game', p.sideboard);
    if (p.topCard) own('library', 'Top of library', { [p.topCard.id]: p.topCard });
  }
  // a named exile zone the server keeps after it empties (e.g. after Norin the Wary returns) is not listed
  for (const e of game.exiles ?? [])
    if (e?.id && !isEmpty(e.cards)) add(`named-exile:${e.id}`, 'named-exile', e.name, '', e.cards);
  for (const w of windows)
    if (w.kind === 'revealed') add(w.id, w.kind, w.source, 'Revealed', w.cards);
    else add(w.id, w.kind, w.source, 'Looked at', fromSimple(w.cards));
  for (const c of game.companion ?? []) add(`companion:${c.name}`, 'companion', c.name, '', c.cards);
  // the hands other players let you see (a watcher sees them in the hand strip)
  if (myId)
    for (const [name, cards] of Object.entries(game.watchedHands ?? {}))
      add(`hand:${name}`, 'hand', name, 'Hand', fromSimple(cards));
  return out;
}
