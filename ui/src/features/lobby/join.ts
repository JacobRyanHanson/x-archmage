/** Joining a table as yourself (TablesPanel join action, docs/spec/client-behavior.md §2.7–2.8). */
import { session, errorMessage } from '@/bridge/client';
import type { DeckCardLists, TableView } from '@/bridge/types';
import { useApp } from '@/state/app';

/** a tournament that isn't constructed: its players build from the draft or sealed pool */
export const isLimitedTournament = (table: TableView) =>
  table.isTournament && !table.gameType.startsWith('Constructed');

/** joinTable / joinTournamentTable as a human: your name, skill 1 */
export async function joinAs(
  roomId: string,
  table: TableView,
  deck: DeckCardLists | null,
  password: string,
): Promise<boolean> {
  const username = useApp.getState().username ?? '';
  const method = table.isTournament ? 'joinTournamentTable' : 'joinTable';
  try {
    return Boolean(
      await session<boolean>(method, roomId, table.tableId, username, 'HUMAN', 1, deck, password),
    );
  } catch (e) {
    useApp.getState().showMessage('Join Table', errorMessage(e));
    return false;
  }
}
