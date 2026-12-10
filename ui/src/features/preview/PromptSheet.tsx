/**
 * Every mode of the prompt banner, stacked with captions, for design review. Answers go nowhere.
 */
import type { PlayerView } from '@/bridge/types';
import { PromptBar } from '@/features/game/PromptBar';
import { tableSurface } from '@/features/game/table-backgrounds';
import type { GameSession } from '@/state/games';
import { useRemember } from '@/features/game/remember';
import { usePrefs } from '@/state/prefs';
import { previewGame } from './fixtures';

interface Sample {
  label: string;
  session: GameSession;
  me?: Partial<PlayerView>;
}

function samples(): Sample[] {
  const base = previewGame();
  const game = base.game!;
  const quiet = {
    ...game,
    stack: {},
    combat: [],
    step: 'PRECOMBAT_MAIN',
    phase: 'PRECOMBAT_MAIN',
  } as typeof game;
  let id = 100;
  const with_ = (s: Partial<GameSession>): GameSession => ({ ...base, options: {}, ...s });
  return [
    { label: 'Priority with something on the stack', session: base },
    {
      label: 'Priority, empty stack (with Undo)',
      session: with_({
        game: quiet,
        feedback: { mode: 'SELECT', message: 'Play spells and abilities', messageId: ++id },
      }),
    },
    {
      label: 'A pass mode is running',
      session: with_({
        game: quiet,
        feedback: { mode: 'SELECT', message: 'Play spells and abilities', messageId: ++id },
      }),
      me: { passedUntilEndOfTurn: true },
    },
    {
      label: 'Yes / no question',
      session: with_({
        game: quiet,
        feedback: {
          mode: 'QUESTION',
          message: 'Use the triggered ability of Thragtusk?',
          messageId: ++id,
          options: { originalId: 'x', autoAnswerMessage: 'Use the triggered ability of {this}?' },
        },
        options: { originalId: 'x', autoAnswerMessage: 'Use the triggered ability of {this}?' },
      }),
    },
    {
      label: 'Yes / no, Remember switched on: Yes or No is given for you from now on',
      session: with_({
        gameId: 'preview-remember-on',
        game: quiet,
        feedback: {
          mode: 'QUESTION',
          message: 'Use the triggered ability of Powerbalance?',
          messageId: ++id,
          options: { originalId: 'y', autoAnswerMessage: 'Use the triggered ability of {this}?' },
        },
        options: { originalId: 'y', autoAnswerMessage: 'Use the triggered ability of {this}?' },
      }),
    },
    {
      label: 'Answered for you (a remembered answer)',
      session: with_({
        game: quiet,
        feedback: { mode: 'INFORM', message: 'Remembered: Mizzix', messageId: ++id, answered: true },
      }),
    },
    {
      label: 'Card order: keep the order shown, now and every time',
      session: with_({
        game: quiet,
        targets: [],
        feedback: {
          mode: 'INFORM',
          message: 'Select a card ORDER to put on the TOP of your library (last one chosen will be topmost)',
          messageId: ++id,
          required: true,
          options: { secondMessage: 'Mirri’s Guile' },
        },
        options: { secondMessage: 'Mirri’s Guile' },
        dialog: {
          kind: 'targetCards',
          messageId: id,
          message: 'Select a card ORDER to put on the TOP of your library',
          cards: Object.fromEntries(
            Object.values(game.myHand)
              .slice(0, 3)
              .map((c) => [c.id, c]),
          ),
          required: true,
        },
      }),
    },
    {
      label: 'Mulligan (custom button names)',
      session: with_({
        game: quiet,
        feedback: {
          mode: 'QUESTION',
          message: 'Mulligan hand down to 6 cards?',
          messageId: ++id,
          options: { 'UI.left.btn.text': 'Mulligan', 'UI.right.btn.text': 'Keep' },
        },
      }),
    },
    {
      label: 'Confirm',
      session: with_({
        game: quiet,
        feedback: { mode: 'CONFIRM', message: 'Pay {2}{U} to counter Lightning Bolt?', messageId: ++id },
      }),
    },
    {
      label: 'Choosing targets',
      session: with_({
        targets: [],
        feedback: {
          mode: 'CANCEL',
          message: 'Select target creature',
          messageId: ++id,
          options: { secondMessage: 'Path to Exile' },
        },
        options: { secondMessage: 'Path to Exile' },
      }),
    },
    {
      label: 'Special action offered',
      session: with_({
        game: quiet,
        feedback: { mode: 'SELECT', message: 'Play spells and abilities', messageId: ++id },
        options: { specialButton: 'Suspend' },
      }),
    },
    {
      label: 'Long message',
      session: with_({
        game: quiet,
        feedback: {
          mode: 'QUESTION',
          message:
            'Search your library for up to two basic land cards, reveal them, put one onto the battlefield tapped and the other into your hand, then shuffle?',
          messageId: ++id,
        },
      }),
    },
    {
      label: 'Waiting for the opponent',
      session: with_({
        game: quiet,
        feedback: { mode: 'INFORM', message: 'Waiting for Mizzix', messageId: ++id },
      }),
    },
    {
      label: 'Game over',
      session: with_({
        game: quiet,
        feedback: { mode: 'END', message: 'You won the game!', messageId: ++id },
      }),
    },
  ];
}

// the sample with Remember switched on (its own game id, so the other samples' switches stay off)
useRemember.setState((s) => ({
  armed: { ...s.armed, 'preview-remember-on': 'yesno|Use the triggered ability of {this}?||' },
}));

export function PromptSheet() {
  const surface = tableSurface(usePrefs((s) => s.tableBackground));
  return (
    <div className={`h-full overflow-y-auto p-8 ${surface.className}`}>
      <h1 className="mb-1 font-display text-xl font-semibold text-fg">Prompt modes</h1>
      <p className="mb-8 text-sm text-fg-2">
        Every way the game can ask you something. Buttons here send nothing.
      </p>
      <div className="flex flex-col items-center gap-7">
        {samples().map((s) => {
          const me = { ...s.session.game!.players[0]!, ...s.me } as PlayerView;
          return (
            <figure key={s.label} className="flex w-full flex-col items-center gap-2">
              <figcaption className="text-xs font-medium tracking-wide text-fg-muted uppercase">
                {s.label}
              </figcaption>
              <div className="w-full">
                <PromptBar session={s.session} me={me} onCloseGame={() => {}} />
              </div>
            </figure>
          );
        })}
      </div>
    </div>
  );
}
