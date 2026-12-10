import { beforeEach, describe, expect, it } from 'vitest';
import type { CallbackPayload } from '@/bridge/types';
import { previewGame } from '@/features/preview/fixtures';
import { useApp } from './app';
import { handShownNote, shareEqual, showUserMessage, useGames } from './games';

const GAME = 'g-1';
const gv = () => previewGame().game!;
const cb = (method: string, data: unknown, messageId = 1) =>
  ({ method, messageId, objectId: GAME, data }) as unknown as CallbackPayload;
const state = () => useGames.getState().games[GAME]!;

describe('games store: LastGameData contract (§1.3, §2)', () => {
  beforeEach(() => {
    useGames.setState({ games: {}, logs: {}, chatToGame: {} });
    useGames.getState().open(GAME, { mode: 'play', playerId: 'p' });
  });

  it('ignores callbacks for games that are not open', () => {
    useGames.getState().handle({ ...cb('GAME_UPDATE', gv()), objectId: 'other' } as CallbackPayload);
    expect(useGames.getState().games.other).toBeUndefined();
  });

  it('GAME_UPDATE shows playable and clears options/targets', () => {
    useGames.getState().handle(
      cb('GAME_TARGET', {
        gameView: gv(),
        cardsView1: {},
        message: 't',
        flag: false,
        targets: ['x'],
        options: { a: 1 },
      }),
    );
    useGames.getState().handle(cb('GAME_UPDATE', gv(), 2));
    expect(state()).toMatchObject({ showPlayable: true, options: null, targets: null, messageId: 2 });
  });

  it('GAME_TARGET with cards opens the target dialog; required → INFORM, otherwise CANCEL', () => {
    const card = Object.values(gv().myHand)[0]!;
    useGames.getState().handle(
      cb('GAME_TARGET', {
        gameView: gv(),
        cardsView1: { [card.id]: card },
        message: 'Pick',
        flag: true,
        targets: [],
        options: {},
      }),
    );
    expect(state().dialog?.kind).toBe('targetCards');
    expect(state().feedback?.mode).toBe('INFORM');
    useGames
      .getState()
      .handle(
        cb(
          'GAME_TARGET',
          { gameView: gv(), cardsView1: {}, message: 'Pick', flag: false, targets: [], options: {} },
          2,
        ),
      );
    expect(state().dialog).toBeNull();
    expect(state().feedback?.mode).toBe('CANCEL');
  });

  it('an options-less update removes the connected target dialog (§2.2 step 11)', () => {
    const card = Object.values(gv().myHand)[0]!;
    useGames.getState().handle(
      cb('GAME_TARGET', {
        gameView: gv(),
        cardsView1: { [card.id]: card },
        message: 'Pick',
        flag: false,
        targets: [],
        options: {},
      }),
    );
    useGames.getState().handle(cb('GAME_UPDATE_AND_INFORM', { gameView: gv(), message: 'Waiting' }, 2));
    expect(state().dialog).toBeNull();
    expect(state().feedback).toMatchObject({ mode: 'INFORM', message: 'Waiting' });
  });

  it('GAME_SELECT → SELECT with playable on; GAME_ASK → QUESTION with options', () => {
    useGames
      .getState()
      .handle(
        cb('GAME_SELECT', { gameView: gv(), message: 'Play', options: { specialButton: 'All attack' } }),
      );
    expect(state()).toMatchObject({
      showPlayable: true,
      feedback: { mode: 'SELECT' },
      options: { specialButton: 'All attack' },
    });
    useGames
      .getState()
      .handle(
        cb(
          'GAME_ASK',
          { gameView: gv(), message: 'Mulligan?', options: { 'UI.left.btn.text': 'Mulligan' } },
          2,
        ),
      );
    expect(state()).toMatchObject({ showPlayable: false, feedback: { mode: 'QUESTION' } });
  });

  it('GAME_CHOOSE_ABILITY keeps the prompt and opens the picker in server order', () => {
    useGames.getState().handle(cb('GAME_SELECT', { gameView: gv(), message: 'Play', options: {} }));
    useGames
      .getState()
      .handle(
        cb(
          'GAME_CHOOSE_ABILITY',
          { gameView: gv(), message: 'Choose', choices: { b: '1. B', a: '2. A' } },
          2,
        ),
      );
    expect(state().feedback?.mode).toBe('SELECT');
    expect(state().dialog).toMatchObject({
      kind: 'ability',
      choices: [
        ['b', '1. B'],
        ['a', '2. A'],
      ],
    });
  });

  it('a later GAME_UPDATE keeps the prompt-set button labels and special flag (G5)', () => {
    useGames.getState().handle(
      cb('GAME_TARGET', {
        gameView: { ...gv(), special: true },
        cardsView1: {},
        message: 'Pick',
        flag: true,
        targets: ['x'],
        options: { 'UI.right.btn.text': 'Done' },
      }),
    );
    useGames.getState().handle(cb('GAME_UPDATE', { ...gv(), special: false }, 2));
    expect(state().options).toBeNull(); // highlights reset…
    expect(state().feedback).toMatchObject({
      mode: 'INFORM',
      options: { 'UI.right.btn.text': 'Done' }, // …but "Done" stays
      special: true,
    });
  });

  it('every view update hides the ability picker and pile dialog, but not a choice (hideAll)', () => {
    const open = (method: string, data: object) =>
      useGames.getState().handle(cb(method, { gameView: gv(), ...data }));
    open('GAME_CHOOSE_ABILITY', { message: 'Choose', choices: { a: '1. A' } });
    useGames.getState().handle(cb('GAME_UPDATE', gv(), 2));
    expect(state().dialog).toBeNull();
    open('GAME_CHOOSE_PILE', { message: 'Pile', cardsView1: {}, cardsView2: {} });
    useGames.getState().handle(cb('GAME_ASK', { gameView: gv(), message: 'Sure?', options: {} }, 3));
    expect(state().dialog).toBeNull();
    open('GAME_CHOOSE_CHOICE', { choice: { message: 'Pick a color', choices: {} }, options: {} });
    useGames.getState().handle(cb('GAME_UPDATE', gv(), 4));
    expect(state().dialog?.kind).toBe('choice');
  });

  it('keeps a question put to everyone at once (the mulligan) through "Waiting for" updates until answered', () => {
    const mulligan = {
      'UI.left.btn.text': 'Mulligan',
      'UI.right.btn.text': 'Keep',
      'archmage.simultaneous': true,
    };
    useGames
      .getState()
      .handle(cb('GAME_ASK', { gameView: gv(), message: 'Mulligan?', options: mulligan }, 2));
    useGames
      .getState()
      .handle(cb('GAME_UPDATE_AND_INFORM', { gameView: gv(), message: 'Waiting for Ann' }, 3));
    expect(state().feedback).toMatchObject({ mode: 'QUESTION', messageId: 2 });
    useGames.getState().markAnswered(GAME);
    useGames
      .getState()
      .handle(cb('GAME_UPDATE_AND_INFORM', { gameView: gv(), message: 'Waiting for Ann' }, 4));
    expect(state().feedback).toMatchObject({ mode: 'INFORM', messageId: 4 });
    // any other question gives way as before
    useGames.getState().handle(cb('GAME_ASK', { gameView: gv(), message: 'Sure?', options: {} }, 5));
    useGames
      .getState()
      .handle(cb('GAME_UPDATE_AND_INFORM', { gameView: gv(), message: 'Waiting for Ann' }, 6));
    expect(state().feedback).toMatchObject({ mode: 'INFORM', messageId: 6 });
  });

  it("announces gaining and losing control of another player's hand once each (GamePanel.updateGame)", () => {
    useApp.setState({ messageDialogs: [] });
    const withHand = { ...gv(), opponentHands: { Mizzix: {} } };
    useGames.getState().handle(cb('GAME_UPDATE', withHand, 2));
    useGames.getState().handle(cb('GAME_UPDATE', withHand, 3));
    useGames.getState().handle(cb('GAME_UPDATE', { ...gv(), opponentHands: {} }, 4));
    expect(useApp.getState().messageDialogs.map((m) => m.message.split('\n')[0])).toEqual([
      "You control other player's turn.",
      "You lost control on other player's turn.",
    ]);
  });

  it('GAME_OVER switches to END and keeps the last view', () => {
    useGames.getState().handle(cb('GAME_OVER', { gameView: null, message: 'You won', options: null }));
    expect(state().feedback?.mode).toBe('END');
    expect(state().over?.message).toBe('You won');
  });

  it('a new view keeps the identity of every unchanged part, and is still a new object', () => {
    useGames.getState().handle(cb('GAME_UPDATE', gv(), 1));
    const before = state().game!;
    const next = gv();
    const opponent = next.players[1]!;
    const changed = { ...next, players: [next.players[0]!, { ...opponent, life: opponent.life - 3 }] };
    useGames.getState().handle(cb('GAME_UPDATE', changed, 2));
    const after = state().game!;
    expect(after).toEqual(changed);
    expect(after).not.toBe(before);
    expect(after.players[0]).toBe(before.players[0]);
    expect(after.players[1]).not.toBe(before.players[1]);
    expect(after.players[1]!.battlefield).toBe(before.players[1]!.battlefield);
    expect(after.myHand).toBe(before.myHand);
    // the very same view again: shared throughout, but a new view object
    useGames.getState().handle(cb('GAME_UPDATE', gv(), 3));
    useGames.getState().handle(cb('GAME_UPDATE', gv(), 4));
    expect(state().game).toEqual(gv());
  });

  it('chat lines go to the log, never replacing the session', () => {
    useGames.getState().setChat(GAME, 'chat-1');
    const session = state();
    const line = { username: 'Mizzix', message: 'hi', time: '21:14', turnInfo: null, messageType: 'TALK' };
    expect(useGames.getState().appendChat('chat-1', line as never)).toBe(true);
    useGames.getState().appendChat('chat-1', { ...line, message: 'again' } as never);
    expect(state()).toBe(session);
    // the client's own start message first, once
    expect(useGames.getState().logs[GAME]!.map((e) => e.type)).toEqual(['USER_INFO', 'TALK', 'TALK']);
    expect(useGames.getState().appendChat('other-chat', line as never)).toBe(false);
  });

  it('a message for you alone is a line in the log, in the notifications until dismissed, not a box', () => {
    useGames
      .getState()
      .handle(
        cb(
          'GAME_INFORM_PERSONAL',
          { gameView: { ...gv(), turn: 7 }, message: 'You have no cards outside the game.' },
          2,
        ),
      );
    const log = useGames.getState().logs[GAME]!;
    expect(log.map((e) => e.type)).toEqual(['USER_INFO', 'PERSONAL']);
    expect(log[1]).toMatchObject({ message: 'You have no cards outside the game.', turnInfo: 'T7' });
    expect(useApp.getState().messageDialogs.map((m) => m.message)).not.toContain(
      'You have no cards outside the game.',
    );
    useGames.getState().closeNote(GAME, log[1]!.id);
    expect(useGames.getState().logs[GAME]![1]!.closed).toBe(true);
  });

  it("another player's hand coming with the game (a request accepted) is a note for you, once", () => {
    const hand = { cards: {} };
    const notes = () => useGames.getState().logs[GAME]?.filter((e) => e.type === 'PERSONAL') ?? [];
    // a hand already shown when the table opens is no news
    useGames.getState().handle(cb('GAME_INIT', { ...gv(), watchedHands: { Lyra: hand } }));
    useGames.getState().handle(cb('GAME_UPDATE', { ...gv(), watchedHands: { Lyra: hand } }, 2));
    expect(notes()).toEqual([]);
    useGames.getState().handle(cb('GAME_UPDATE', { ...gv(), watchedHands: { Lyra: hand, Mizzix: hand } }, 3));
    useGames.getState().handle(cb('GAME_UPDATE', { ...gv(), watchedHands: { Lyra: hand, Mizzix: hand } }, 4));
    expect(notes().map((e) => e.message)).toEqual([handShownNote('Mizzix')]);
  });

  it('an answer to your hand request goes to the notifications of the game on screen, with its turn', () => {
    useGames.getState().handle(cb('GAME_UPDATE', { ...gv(), turn: 7 }));
    useApp.setState({ requestsInChat: GAME, messageDialogs: [] });
    showUserMessage('Request to show hand cards', 'You can see already the hand cards of player Lyra!');
    const note = useGames.getState().logs[GAME]!.at(-1)!;
    expect(note).toMatchObject({
      type: 'PERSONAL',
      turnInfo: 'T7',
      message: 'You can already see the hand of player Lyra!',
    });
    // with no game on screen, a box as before
    useApp.setState({ requestsInChat: null });
    showUserMessage(
      'Request to show hand cards',
      'Player Lyra does not allow to request to show hand cards!',
    );
    expect(useApp.getState().messageDialogs.at(-1)).toMatchObject({
      title: 'Request to show hand',
      message: 'Player Lyra does not allow requests to see their hand!',
    });
  });
});

describe('shareEqual', () => {
  it('returns the old object for equal parts and the new one for changed parts', () => {
    const prev = { a: { b: [1, 2] }, c: { d: 1 }, e: [{ f: 1 }] };
    const next = { a: { b: [1, 2] }, c: { d: 2 }, e: [{ f: 1 }, { f: 2 }] };
    const shared = shareEqual(prev, next);
    expect(shared).toEqual(next);
    expect(shared.a).toBe(prev.a);
    expect(shared.c).not.toBe(prev.c);
    expect(shared.e[0]).toBe(prev.e[0]);
    expect(shareEqual(prev, structuredClone(prev))).toBe(prev);
    expect(shareEqual({ a: 1 }, { a: 1, b: undefined })).toEqual({ a: 1, b: undefined });
  });
});
