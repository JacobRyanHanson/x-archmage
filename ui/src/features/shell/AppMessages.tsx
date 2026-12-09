/**
 * Everything the app tells you outside a screen of its own, shown over whatever screen is open:
 *
 * - notices: short toasts at the top (an action the server refused, a disconnect, …), gone after a few seconds
 *   unless sticky;
 * - messages: SERVER_MESSAGE, SHOW_USERMESSAGE, GAME_ERROR and the bridge's own messages, one modal at a time
 *   (the old client's showMessageDialog);
 * - requests: USER_REQUEST_DIALOG (another player asks to roll back or to see your hand), answered with the
 *   button's PlayerAction exactly as UserRequestDialog / MageFrame.sendUserReplay did;
 * - the reconnect offer after the connection is lost ("Connection lost" in MageFrame.disconnected).
 */
import clsx from 'clsx';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { UserRequestMessage } from '@/bridge/types';
import { RichText } from '@/components/mtg/RichText';
import { Button, Dialog, Tooltip } from '@/components/ui/primitives';
import { playerAction } from '@/features/game/actions';
import { useApp, type Notice } from '@/state/app';
import { reconnect } from '@/state/session';

export function AppMessages() {
  return (
    <>
      <Notices />
      <Requests />
    </>
  );
}

const TONES: Record<Notice['tone'], { icon: React.ReactNode; tint: string }> = {
  info: { icon: <Info />, tint: 'text-info' },
  success: { icon: <CircleCheck />, tint: 'text-success' },
  warning: { icon: <TriangleAlert />, tint: 'text-warning' },
  danger: { icon: <CircleAlert />, tint: 'text-danger' },
};

/** toasts, newest at the bottom of the stack, under the top bar so they never cover the hand or the prompt */
function Notices() {
  const notices = useApp((s) => s.notices);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-14 z-[60] flex flex-col items-center gap-2 px-4"
    >
      <AnimatePresence initial={false}>
        {notices.map((notice) => (
          <motion.div
            key={notice.id}
            layout
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: [0.05, 0.7, 0.1, 1] }}
            role={notice.tone === 'danger' ? 'alert' : 'status'}
            className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-lg bg-bg-2 py-2.5 pr-2 pl-3.5 shadow-[inset_0_0_0_1px_var(--color-line-strong),0_12px_32px_rgb(0_0_0/0.5)]"
          >
            <span className={clsx('shrink-0 [&>svg]:size-[18px]', TONES[notice.tone].tint)}>
              {TONES[notice.tone].icon}
            </span>
            {/* the title alone; any detail (the server's reason) is on hover */}
            {notice.body ? (
              <Tooltip content={notice.body}>
                <p className="min-w-0 flex-1 text-sm leading-snug font-medium text-fg">{notice.title}</p>
              </Tooltip>
            ) : (
              <p className="min-w-0 flex-1 text-sm leading-snug font-medium text-fg">{notice.title}</p>
            )}
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Dismiss"
              className="-my-1 shrink-0"
              onClick={() => useApp.getState().dismissNotice(notice.id)}
            >
              <X className="size-4" />
            </Button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/**
 * The modal queue (each one's buttons share the footer's width evenly): the reconnect offer first, then server requests, then plain messages, one at a time (each
 * waits for the one before it, as the old client's modal boxes did).
 */
function Requests() {
  const reconnectOffer = useApp((s) => s.reconnectOffer);
  const request = useApp((s) => s.userRequests[0]);
  const message = useApp((s) => s.messageDialogs[0]);
  const server = useApp((s) => s.serverLabel);

  if (reconnectOffer) {
    const answer = (yes: boolean) => {
      useApp.setState({ reconnectOffer: null });
      if (yes) void reconnect();
    };
    return (
      <Dialog
        open
        onOpenChange={() => answer(false)}
        title="Connection lost"
        width="sm"
        footer={
          <>
            <Button onClick={() => answer(false)}>No</Button>
            <Button variant="primary" autoFocus onClick={() => answer(true)}>
              Reconnect
            </Button>
          </>
        }
      >
        <p className="text-sm leading-relaxed text-fg-2">
          The connection to the server was lost. Reconnect to {server ?? 'the server'}?
        </p>
      </Dialog>
    );
  }

  if (request) return <RequestDialog key={requestKey(request)} request={request} />;

  if (message) {
    const close = () => useApp.getState().closeMessage(message.id);
    // a game error is a stack trace and the recent log: shown as-is, in a box that scrolls rather than wraps
    const trace = /\n\s+at /.test(message.message);
    return (
      <Dialog
        key={message.id}
        open
        onOpenChange={close}
        title={message.title || 'Message'}
        width={trace ? 'lg' : 'sm'}
        footer={
          <Button variant="primary" autoFocus onClick={close}>
            OK
          </Button>
        }
      >
        {trace ? (
          <pre className="max-h-[50vh] overflow-auto rounded-md bg-bg-0/60 p-3 font-mono text-xs leading-relaxed text-fg-2 shadow-[inset_0_0_0_1px_var(--color-line)]">
            {message.message}
          </pre>
        ) : (
          // server text may carry HTML and {mana} symbols
          <div className="text-sm leading-relaxed break-words whitespace-pre-wrap text-fg-2 [&_b]:text-fg">
            <RichText text={message.message} />
          </div>
        )}
      </Dialog>
    );
  }
  return null;
}

const requestKey = (r: UserRequestMessage) => `${r.gameId}:${r.relatedUserId}:${r.title}:${r.message}`;

/** USER_REQUEST_DIALOG: up to three buttons, each answering with its PlayerAction (none for a plain "Reject"). */
function RequestDialog({ request }: { request: UserRequestMessage }) {
  const buttons = (
    [
      [request.button1Text, request.button1Action],
      [request.button2Text, request.button2Action],
      [request.button3Text, request.button3Action],
    ] as const
  ).filter(([text]) => text);
  const answer = (action: UserRequestMessage['button1Action'] | null) => {
    useApp.getState().shiftUserRequest();
    // MageFrame.sendUserReplay: no action sends nothing; client-side actions never come from the server here
    if (!action || action.startsWith('CLIENT_')) return;
    playerAction(request.gameId, action, request.relatedUserId ? { uuid: request.relatedUserId } : null);
  };
  return (
    <Dialog
      open
      onOpenChange={() => undefined}
      dismissible={false}
      title={request.title || 'Request'}
      width="sm"
      footer={buttons.map(([text, action], i) => (
        // the first button (Accept) is the main one, on the right; the others are quieter, to its left
        <Button
          key={text}
          variant={i === 0 ? 'primary' : 'secondary'}
          autoFocus={i === 0}
          className={clsx('flex-1', i === 0 && 'order-last')}
          onClick={() => answer(action)}
        >
          {text}
        </Button>
      ))}
    >
      <div className="text-sm leading-relaxed text-fg-2 [&_b]:font-semibold [&_b]:text-fg">
        <RichText text={request.message} />
      </div>
    </Dialog>
  );
}
