/**
 * USER_REQUEST_DIALOG (another player asks to roll back or to see your hand): its buttons and the answer, shared by
 * the dialog (AppMessages) and a game's chat (SidePanel), which shows the requests of the game on screen.
 */
import type { UserRequestMessage } from '@/bridge/types';
import { playerAction } from '@/features/game/actions';
import { useApp } from '@/state/app';
import { tidyServerText } from '@/state/serverText';

/** a request's title and message as shown (the server's words tidied) */
export const requestText = (request: UserRequestMessage) => ({
  title: tidyServerText(request.title || 'Request'),
  message: tidyServerText(request.message),
});

/** a request's buttons (up to three), each with the PlayerAction it answers with (none for a plain "Reject") */
export function requestButtons(request: UserRequestMessage) {
  return (
    [
      [request.button1Text, request.button1Action],
      [request.button2Text, request.button2Action],
      [request.button3Text, request.button3Action],
    ] as const
  ).filter(([text]) => text);
}

/** answers a request with one of its buttons' actions, and drops it from the queue */
export function answerRequest(
  request: UserRequestMessage,
  action: UserRequestMessage['button1Action'] | null,
) {
  useApp.getState().dropUserRequest(request);
  // MageFrame.sendUserReplay: no action sends nothing; client-side actions never come from the server here
  if (!action || action.startsWith('CLIENT_')) return;
  playerAction(request.gameId, action, request.relatedUserId ? { uuid: request.relatedUserId } : null);
}
