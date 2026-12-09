/**
 * The New Tournament dialog's OK (NewTournamentDialog.btnOkActionPerformed, docs/spec/client-behavior.md §3.2):
 * create the tournament table, seat the AIs (they all play your deck), then join yourself with the password.
 */
import { session } from '@/bridge/client';
import type { PlayerType, TableView, TournamentOptions } from '@/bridge/types';
import { deckAt } from '@/features/decks/library';
import { useApp } from '@/state/app';
import { seatName } from './tableSettings';

export interface CreateTournamentRequest {
  roomId: string;
  username: string;
  options: TournamentOptions;
  /** each extra seat's type and skill */
  seatTypes: PlayerType[];
  seatSkills: number[];
  /** your deck (library path), also sent for limited types as the old dialog did */
  deck: string | null;
}

/** true once you sit at the new tournament (the waiting panel follows from JOINED_TABLE) */
export async function createTournament(req: CreateTournamentRequest): Promise<boolean> {
  const { roomId, username, options } = req;
  // a refusal comes with the server's own message ("It's only allowed to use a maximum of N AI players.")
  const table = await session<TableView | null>('createTournamentTable', roomId, options);
  if (!table) return false;
  const deck = await deckAt(req.deck);
  for (const [i, type] of req.seatTypes.entries()) {
    if (type === 'HUMAN') continue;
    const skill = req.seatSkills[i] ?? 2;
    if (
      !(await session<boolean>(
        'joinTournamentTable',
        roomId,
        table.tableId,
        seatName(i),
        type,
        skill,
        deck,
        '',
      ))
    ) {
      await session('removeTable', roomId, table.tableId);
      return false;
    }
  }
  if (
    await session<boolean>(
      'joinTournamentTable',
      roomId,
      table.tableId,
      username,
      'HUMAN',
      1,
      deck,
      options.password,
    )
  )
    return true;
  useApp.getState().showMessage('Error', 'Error joining tournament.');
  await session('removeTable', roomId, table.tableId);
  return false;
}
