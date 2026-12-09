/** What the server offers the New table and New tournament dialogs, fetched once per connection. */
import { cards, session } from '@/bridge/client';
import type { GameTypeView, PlayerType, TournamentTypeView } from '@/bridge/types';
import { useApp } from '@/state/app';

export interface TableChoices {
  gameTypes: GameTypeView[];
  deckTypes: string[];
  playerTypes: PlayerType[];
}

export interface TournamentChoices {
  tournamentTypes: TournamentTypeView[];
  /** the constructed game types (getTournamentGameTypes) */
  gameTypes: GameTypeView[];
  deckTypes: string[];
  playerTypes: PlayerType[];
  draftCubes: string[];
  /** sets with boosters, newest first (ExpansionRepository.getWithBoostersSortedByReleaseDate) */
  sets: { code: string; name: string }[];
}

/** one fetch per connection; a failure is asked again next time; the previews seed a fixed answer */
function perConnection<T>(load: () => Promise<T>) {
  let cached: { key: string; value: Promise<T> } | null = null;
  return {
    get(): Promise<T> {
      const key = `${useApp.getState().serverLabel}|${useApp.getState().username}`;
      if (cached?.key !== key && cached?.key !== '*') {
        const value = load().catch((e: unknown) => {
          cached = null;
          throw e;
        });
        cached = { key, value };
      }
      return cached.value;
    },
    seed(value: T): void {
      cached = { key: '*', value: Promise.resolve(value) };
    },
  };
}

const tables = perConnection<TableChoices>(async () => {
  const [gameTypes, deckTypes, playerTypes] = await Promise.all([
    session<GameTypeView[]>('getGameTypes'),
    session<string[]>('getDeckTypes'),
    session<PlayerType[]>('getPlayerTypes'),
  ]);
  return { gameTypes, deckTypes, playerTypes };
});

const tournaments = perConnection<TournamentChoices>(async () => {
  const [tournamentTypes, gameTypes, deckTypes, playerTypes, draftCubes, sets] = await Promise.all([
    session<TournamentTypeView[]>('getTournamentTypes'),
    session<GameTypeView[]>('getTournamentGameTypes'),
    session<string[]>('getDeckTypes'),
    session<PlayerType[]>('getPlayerTypes'),
    session<string[]>('getDraftCubes'),
    cards<{ code: string; name: string; boosters: boolean }[]>('getSets'),
  ]);
  return {
    tournamentTypes,
    gameTypes,
    deckTypes,
    playerTypes,
    draftCubes: draftCubes ?? [],
    sets: sets.filter((s) => s.boosters).map(({ code, name }) => ({ code, name })),
  };
});

export const tableChoices = tables.get;
export const seedTableChoices = tables.seed;
export const tournamentChoices = tournaments.get;
export const seedTournamentChoices = tournaments.seed;
