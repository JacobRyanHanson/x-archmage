import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CallbackPayload } from '@/bridge/types';
import { previewGame } from '@/features/preview/fixtures';
import { useGames } from '@/state/games';
import { sendBoolean, sendInteger, sendString, sendUUID, setPreviewSink } from './actions';
import { CHOOSE_OPTION_CANCEL_ID, CHOOSE_OPTION_DONE_ID } from './model';
import { keepOrder, promptKey, useRemember } from './remember';

const GAME = 'g-remember';
const gv = () => previewGame().game!;
let id = 10;
const cb = (method: string, data: unknown) =>
  ({ method, messageId: ++id, objectId: GAME, data }) as unknown as CallbackPayload;
const handle = (method: string, data: unknown) => useGames.getState().handle(cb(method, data));
const state = () => useGames.getState().games[GAME]!;
let sent: unknown[][] = [];

const target = (targets: string[], message = 'Select target opponent', about = 'Mirri’s Guile') =>
  handle('GAME_TARGET', {
    gameView: gv(),
    cardsView1: {},
    message,
    flag: true,
    targets,
    options: { secondMessage: about },
  });
const remember = () => useRemember.getState().arm(GAME, promptKey(state())!.key);

describe('remembered answers', () => {
  beforeEach(() => {
    useGames.setState({ games: {}, logs: {}, chatToGame: {} });
    useGames.getState().open(GAME, { mode: 'play', playerId: gv().players[0]!.playerId });
    useRemember.setState({ rules: {}, armed: {} });
    sent = [];
    setPreviewSink((method, args) => sent.push([method, ...args]));
  });
  afterEach(() => setPreviewSink(null));

  it('a yes/no with Remember on becomes the server’s own auto-answer, listed to forget', () => {
    handle('GAME_ASK', {
      gameView: gv(),
      message: 'Use the triggered ability of Powerbalance?',
      options: { originalId: 'orig', autoAnswerMessage: 'Use the triggered ability of {this}?' },
    });
    remember();
    sendBoolean(GAME, true);
    expect(sent).toEqual([
      ['sendPlayerAction', 'REQUEST_AUTO_ANSWER_ID_YES', GAME, expect.anything()],
      ['sendPlayerBoolean', GAME, true],
    ]);
    const rules = useRemember.getState().rules[GAME]!;
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatchObject({ kind: 'yesno', label: 'Yes' });

    // the server answers it from now on: the client sends nothing for the next one
    sent = [];
    handle('GAME_ASK', {
      gameView: gv(),
      message: 'Use the triggered ability of Powerbalance?',
      options: { originalId: 'orig', autoAnswerMessage: 'Use the triggered ability of {this}?' },
    });
    expect(sent).toEqual([]);

    // forgetting it resets the server's answers (it can only reset all), the others sent again
    useRemember.getState().forget(GAME, rules[0]!.key);
    expect(sent.map((s) => s[1])).toEqual(['REQUEST_AUTO_ANSWER_RESET_ALL']);
  });

  it('a question no card asks (the mulligan, on our server or a stock one) has no Remember', () => {
    handle('GAME_ASK', { gameView: gv(), message: 'Mulligan?', options: { 'archmage.simultaneous': true } });
    expect(promptKey(state())).toBeNull();
    handle('GAME_ASK', {
      gameView: gv(),
      message: 'Mulligan hand down to 6 cards?',
      options: { 'UI.left.btn.text': 'Mulligan', 'UI.right.btn.text': 'Keep' },
    });
    expect(promptKey(state())).toBeNull();
  });

  it('a target is picked again for you while it can be, and the prompt reads what was answered', () => {
    const opponent = gv().players[1]!;
    target([opponent.playerId]);
    remember();
    sendUUID(GAME, opponent.playerId);
    expect(useRemember.getState().rules[GAME]![0]).toMatchObject({ kind: 'target', label: opponent.name });

    sent = [];
    target([opponent.playerId]);
    expect(sent).toEqual([['sendPlayerUUID', GAME, opponent.playerId]]);
    expect(state().feedback).toMatchObject({ mode: 'INFORM', message: `Remembered: ${opponent.name}` });

    // the target can't be chosen this time: asked as usual
    sent = [];
    target(['someone-else']);
    expect(sent).toEqual([]);
    expect(state().feedback?.mode).toBe('INFORM');
    expect(state().feedback?.answered).toBeFalsy();
  });

  it('the same prompt again straight after an answer that did nothing is shown, never answered in a loop', () => {
    const opponent = gv().players[1]!;
    target([opponent.playerId]);
    remember();
    sendUUID(GAME, opponent.playerId);
    sent = [];
    target([opponent.playerId]);
    target([opponent.playerId]);
    expect(sent).toHaveLength(1);
  });

  it('Remember stays on for the next pick about the same card, and goes off for anything else', () => {
    const opponent = gv().players[1]!;
    target([opponent.playerId], 'Select targets (selected 0 of 2)');
    remember();
    sendUUID(GAME, opponent.playerId);
    target([opponent.playerId], 'Select targets (selected 1 of 2)');
    expect(useRemember.getState().armed[GAME]).toBe(promptKey(state())!.key);
    sendBoolean(GAME, false); // Done
    expect(useRemember.getState().rules[GAME]!.map((r) => r.label)).toEqual([opponent.name, 'Done']);
    target([opponent.playerId], 'Select target creature', 'Another card');
    expect(useRemember.getState().armed[GAME]).toBeNull();
  });

  it('a list choice, an amount and a mode are answered again when the same question comes', () => {
    const choice = (message: string) =>
      handle('GAME_CHOOSE_CHOICE', {
        gameView: gv(),
        choice: { message, required: true, choices: ['White', 'Blue'], keyChoices: {} },
      });
    choice('Choose a color');
    remember();
    sendString(GAME, 'Blue');
    useGames.getState().clearDialog(GAME);
    sent = [];
    choice('Choose a color');
    expect(sent).toEqual([['sendPlayerString', GAME, 'Blue']]);
    expect(state().dialog).toBeNull();

    handle('GAME_GET_AMOUNT', { gameView: gv(), message: 'How much life?', min: 0, max: 5 });
    remember();
    sendInteger(GAME, 3);
    sent = [];
    handle('GAME_GET_AMOUNT', { gameView: gv(), message: 'How much life?', min: 0, max: 5 });
    expect(sent).toEqual([['sendPlayerInteger', GAME, 3]]);

    // a mode by its text: its id is new each time
    const modes = (first: string) =>
      handle('GAME_CHOOSE_ABILITY', {
        gameView: gv(),
        message: 'Choose mode<br>Black Market Connections',
        choices: { [first]: '1. Create a Treasure token', other: '2. Draw a card' },
      });
    modes('m1');
    remember();
    sendUUID(GAME, 'm1');
    sent = [];
    modes('m2');
    expect(sent).toEqual([['sendPlayerUUID', GAME, 'm2']]);
  });

  it('a modal spell with one mode left and no Done chooses it without asking', () => {
    const ask = (choices: Record<string, string>) =>
      handle('GAME_CHOOSE_ABILITY', {
        gameView: gv(),
        message: "Choose mode (selected 1 of 2, min 2)<br>Kolaghan's Command",
        choices,
      });
    ask({ m3: '3. destroy target artifact', [CHOOSE_OPTION_CANCEL_ID]: 'Cancel' });
    expect(sent).toEqual([['sendPlayerUUID', GAME, 'm3']]);
    expect(state().dialog).toBeNull();
    expect(state().feedback?.message).toBe('Only mode left: Destroy target artifact');
    // asked the same again straight after: shown, never a loop
    sent = [];
    ask({ m3: '3. destroy target artifact', [CHOOSE_OPTION_CANCEL_ID]: 'Cancel' });
    expect(sent).toEqual([]);
    // with Done to stop at, or two modes, it asks
    useGames.getState().answeredFor(GAME, '');
    ask({ m3: '3. destroy target artifact', [CHOOSE_OPTION_DONE_ID]: 'Done' });
    ask({ m3: '3. destroy target artifact', m4: '4. deal 2 damage' });
    expect(sent).toEqual([]);
  });

  it('the order of replacement effects is remembered by the app, listed, and found again by its text', () => {
    const replacement = (a: string, b: string) =>
      handle('GAME_CHOOSE_CHOICE', {
        gameView: gv(),
        choice: {
          message: 'Choose replacement effect to resolve first',
          required: true,
          keyChoices: {
            [a]: 'Rest in Peace: exile it instead',
            [b]: 'Leyline of the Void: exile it instead',
          },
          specialEnabled: true,
          specialText: 'Remember answer',
        },
      });
    replacement('k1', 'k2');
    remember();
    sendString(GAME, 'k2');
    expect(useRemember.getState().rules[GAME]![0]).toMatchObject({
      kind: 'choice',
      label: 'Leyline of the Void: exile it instead',
    });
    useGames.getState().clearDialog(GAME);
    sent = [];
    replacement('k3', 'k4'); // new keys, the same effects
    expect(sent).toEqual([['sendPlayerString', GAME, 'k4']]);
  });

  it('“Keep this order” puts cards back as shown: on top, the first shown is chosen last', () => {
    const cards = Object.values(gv().myHand).slice(0, 3);
    const order = (n: number) =>
      handle('GAME_TARGET', {
        gameView: gv(),
        cardsView1: Object.fromEntries(cards.slice(0, n).map((c) => [c.id, c])),
        message: 'Select a card ORDER to put on the TOP of your library (last one chosen will be topmost)',
        flag: true,
        targets: [],
        options: { secondMessage: 'Mirri’s Guile' },
      });
    order(3);
    keepOrder(GAME);
    expect(sent).toEqual([['sendPlayerUUID', GAME, cards[2]!.id]]);
    order(2);
    expect(sent.at(-1)).toEqual(['sendPlayerUUID', GAME, cards[1]!.id]);
  });
});
