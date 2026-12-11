import { describe, expect, it } from 'vitest';
import { previewGame } from '@/features/preview/fixtures';
import type { GameSession } from '@/state/games';
import {
  battlefieldRows,
  confirmSide,
  filterBoard,
  findCard,
  highlighting,
  promptButtons,
  seating,
  showsPT,
  shownPT,
} from './model';

const base = (): GameSession => previewGame();

describe('highlighting (§6.1)', () => {
  it('marks playable objects only while showPlayable', () => {
    const s = base();
    const id = Object.keys(s.game!.canPlayObjects.objects)[0]!;
    expect(highlighting(s).marks(id, 'HAND').playable).toBe(true);
    expect(highlighting({ ...s, showPlayable: false }).marks(id, 'HAND').playable).toBe(false);
  });

  it('zone-filters targets, except in revealed/companion windows; looked-at gets playable only', () => {
    const s = { ...base(), targets: ['c'], options: { targetZone: 'GRAVEYARD', chosenTargets: ['c'] } };
    const hl = highlighting(s);
    expect(hl.marks('c', 'HAND')).toMatchObject({ choosable: false, selected: false });
    expect(hl.marks('c', 'GRAVEYARD')).toMatchObject({ choosable: true, selected: true });
    expect(hl.marks('c', 'ALL')).toMatchObject({ choosable: true, selected: true });
    expect(hl.marks('c', 'ALL', true)).toMatchObject({ choosable: false, selected: false });
  });

  it('counts only "other" abilities as important', () => {
    const s = base();
    const goyf = Object.values(s.game!.players[0]!.battlefield).find((p) => p.name === 'Tarmogoyf')!;
    expect(highlighting(s).marks(goyf.id, 'BATTLEFIELD').important).toBe(1);
  });

  it('marks targets and chosen ids, filtered by targetZone', () => {
    const s = {
      ...base(),
      targets: ['a', 'b'],
      options: { chosenTargets: ['b'], targetZone: 'BATTLEFIELD' },
    };
    const hl = highlighting(s);
    expect(hl.marks('a', 'BATTLEFIELD')).toMatchObject({ choosable: true, selected: false });
    expect(hl.marks('b', 'BATTLEFIELD')).toMatchObject({ choosable: true, selected: true });
    expect(hl.marks('a', 'GRAVEYARD').choosable).toBe(false);
    expect(hl.playerTarget('b')).toBe('selected');
    expect(hl.playerTarget('a')).toBe('choosable');
    expect(hl.playerTarget('z')).toBeNull();
  });

  it('marks possible attackers/blockers only on the battlefield', () => {
    const s = { ...base(), options: { possibleAttackers: ['x'], possibleBlockers: ['y'] } };
    const hl = highlighting(s);
    expect(hl.marks('x', 'BATTLEFIELD').combat).toBe(true);
    expect(hl.marks('y', 'BATTLEFIELD').combat).toBe(true);
    expect(hl.marks('x', 'HAND').combat).toBe(false);
  });
});

describe('promptButtons (§5.1, §9)', () => {
  const fb = (
    mode: NonNullable<GameSession['feedback']>['mode'],
    options: Record<string, unknown> | null = null,
    special = false,
  ) => ({ mode, message: 'm', messageId: 1, options, special });

  it('uses the mode defaults', () => {
    const s = base();
    expect(promptButtons(s, fb('QUESTION'), null)).toMatchObject({ left: 'Yes', right: 'No' });
    expect(promptButtons(s, fb('CONFIRM'), null)).toMatchObject({ left: 'OK', right: 'Cancel' });
    expect(promptButtons(s, fb('CANCEL'), null)).toMatchObject({ left: null, right: 'Cancel' });
    expect(promptButtons(s, fb('SELECT'), null)).toMatchObject({ left: null, right: 'Done' });
    expect(promptButtons(s, fb('INFORM'), null)).toMatchObject({ left: null, right: null });
    expect(promptButtons(s, fb('END'), null)).toMatchObject({ right: 'Close game' });
  });

  it("applies the prompt's UI.left/right.btn.text overrides, including showing Done in INFORM", () => {
    const s = { ...base(), options: null }; // a later GAME_UPDATE cleared the session options (G5)
    const mulligan = fb('QUESTION', { 'UI.left.btn.text': 'Mulligan', 'UI.right.btn.text': 'Keep' });
    expect(promptButtons(s, mulligan, null)).toMatchObject({ left: 'Mulligan', right: 'Keep' });
    expect(promptButtons(s, fb('INFORM', { 'UI.right.btn.text': 'Done' }), null).right).toBe('Done');
    expect(promptButtons(s, fb('SELECT', { 'UI.right.btn.text': '' }), null).right).toBeNull();
  });

  it('shows Special from specialButton or the special flag the prompt carried', () => {
    const s = base();
    expect(promptButtons(s, fb('SELECT', { specialButton: 'All attack' }), null).special).toBe('All attack');
    expect(promptButtons(s, fb('SELECT', null, true), null).special).toBe('Special');
    // the live GameView doesn't add or remove it after the prompt (G5)
    const g = { ...s, game: { ...s.game!, special: true } };
    expect(promptButtons(g, fb('QUESTION', null, false), null).special).toBeNull();
  });

  it('offers undo only in SELECT with saved states and an empty stack, or a trigger on top', () => {
    const g = base();
    const me = g.game!.players[0]!;
    expect(promptButtons(g, fb('SELECT'), me).undo).toBe(false); // stack has Lightning Bolt
    const empty = { ...g, game: { ...g.game!, stack: {} } };
    expect(promptButtons(empty, fb('SELECT'), me).undo).toBe(true);
    expect(promptButtons(empty, fb('CANCEL'), me).undo).toBe(false);
    expect(promptButtons(empty, fb('SELECT'), { ...me, statesSavedSize: 0 }).undo).toBe(false);
    // one's own trigger on top, its targets just chosen: undo takes them back
    const bolt = Object.values(g.game!.stack)[0]!;
    const trigger = { ...bolt, abilityType: 'TRIGGERED_NONMANA' as const };
    const triggered = { ...g, game: { ...g.game!, stack: { [trigger.id]: trigger } } };
    expect(promptButtons(triggered, fb('SELECT'), me).undo).toBe(true);
  });

  it('confirm (F2) picks the affirmative visible button only (§5.2)', () => {
    expect(confirmSide({ left: 'Yes', right: 'No', special: null, undo: false })).toBe('left');
    expect(confirmSide({ left: null, right: 'Done', special: null, undo: false })).toBe('right');
    expect(confirmSide({ left: 'Mulligan', right: 'Keep', special: null, undo: false })).toBeNull();
  });
});

describe('battlefieldRows', () => {
  it('nests attachments under their host and stacks identical untouched lands', () => {
    const s = base();
    const me = s.game!.players[0]!;
    const rows = battlefieldRows(
      me.battlefield,
      highlighting({ ...s, showPlayable: false }).marks,
      new Set(),
    );
    const goyf = rows.creatures.find((g) => g.top.name === 'Tarmogoyf')!;
    expect(goyf.attachments.map((a) => a.name)).toEqual(['Rancor']);
    expect(rows.other.some((g) => g.top.name === 'Rancor')).toBe(false);
    const forests = rows.lands.filter((g) => g.top.name === 'Forest');
    // one stack: the untapped pair in front, the tapped pair lying behind them
    expect(forests.map((g) => g.members.map((m) => m.tapped))).toEqual([[false, false, true, true]]);
    expect(rows.other.map((g) => g.top.name)).toEqual(['Sol Ring']);
  });

  it('stacks a land played this turn with its copies (summoning sickness only parts creatures)', () => {
    const s = base();
    const me = s.game!.players[0]!;
    const marks = highlighting({ ...s, showPlayable: false }).marks;
    const all = Object.values(me.battlefield);
    const fresh = Object.fromEntries(
      all.map((p, i) => [p.id, p.name === 'Forest' && i % 2 ? { ...p, summoningSickness: true } : p]),
    );
    const forests = battlefieldRows(fresh, marks, new Set()).lands.filter((g) => g.top.name === 'Forest');
    expect(forests).toHaveLength(1);
  });

  it("keeps a stack's key as its cards tap, its untapped copies in front", () => {
    const s = base();
    const me = s.game!.players[0]!;
    const marks = highlighting({ ...s, showPlayable: false }).marks;
    const forestsOf = (battlefield: typeof me.battlefield) =>
      battlefieldRows(battlefield, marks, new Set()).lands.filter((g) => g.top.name === 'Forest');
    // the tapped Forests first in the server's order
    const all = Object.values(me.battlefield).sort((a, b) => Number(b.tapped) - Number(a.tapped));
    const [before] = forestsOf(Object.fromEntries(all.map((p) => [p.id, p])));
    expect(before!.top.tapped).toBe(false);
    const untap = Object.fromEntries(all.map((p) => [p.id, { ...p, tapped: false }]));
    const tapAll = Object.fromEntries(
      all.map((p) => [p.id, { ...p, tapped: p.name === 'Forest' || p.tapped }]),
    );
    expect(forestsOf(untap).map((g) => g.key)).toEqual([before!.key]);
    expect(forestsOf(tapAll).map((g) => g.key)).toEqual([before!.key]);
  });

  it('stacks identical permanents of any kind, but not ones that differ', () => {
    const s = base();
    const goyf = Object.values(s.game!.players[0]!.battlefield).find((p) => p.name === 'Tarmogoyf')!;
    const token = { ...goyf, attachments: [], isToken: true, name: 'Soldier', power: '1', toughness: '1' };
    const board = Object.fromEntries(
      [
        { ...token, id: 't1' },
        { ...token, id: 't2', tapped: true },
        { ...token, id: 't3' },
        { ...token, id: 't4', damage: 1 },
        { ...token, id: 't5', counters: [{ name: 'P1P1', count: 1, description: '' }] },
      ].map((p) => [p.id, p]),
    );
    const rows = battlefieldRows(board, highlighting({ ...s, showPlayable: false }).marks, new Set(['t3']));
    // t3 attacks, t4 is damaged, t5 has a counter: each on its own
    expect(rows.creatures.map((g) => g.members.map((m) => m.id))).toEqual([
      ['t1', 't2'],
      ['t3'],
      ['t4'],
      ['t5'],
    ]);
    expect(rows.creatures[0]!.key).toBe('t1');
  });

  it('never stacks a land that is a target', () => {
    const s = base();
    const me = s.game!.players[0]!;
    const forest = Object.values(me.battlefield).find((p) => p.name === 'Forest' && !p.tapped)!;
    const hl = highlighting({ ...s, targets: [forest.id], showPlayable: false });
    const rows = battlefieldRows(me.battlefield, hl.marks, new Set());
    expect(rows.lands.find((g) => g.top.id === forest.id)?.members).toHaveLength(1);
  });
});

describe('filterBoard', () => {
  const board = () => base().game!.players[0]!.battlefield;
  it('hides the chosen kinds, with what is attached to them, and counts them', () => {
    const lands = Object.values(board()).filter((p) => p.cardTypes.includes('LAND')).length;
    const { shown, hidden } = filterBoard(board(), ['LAND'], () => false);
    expect(Object.values(shown).some((p) => p.cardTypes.includes('LAND'))).toBe(false);
    expect(hidden).toEqual({ count: lands, parts: [`${lands} lands`] });
    const creatures = filterBoard(board(), ['CREATURE'], () => false);
    expect(Object.values(creatures.shown).map((p) => p.name)).not.toContain('Rancor');
    expect(creatures.hidden!.parts.at(-1)).toBe('1 attached');
  });

  it('never hides what is kept (in combat, a target) or anything when nothing is hidden', () => {
    const goyf = Object.values(board()).find((p) => p.name === 'Tarmogoyf')!;
    const { shown } = filterBoard(board(), ['CREATURE'], (id) => id === goyf.id);
    expect(shown[goyf.id]).toBeDefined();
    expect(Object.values(shown).map((p) => p.name)).toContain('Rancor');
    const all = board();
    expect(filterBoard(all, [], () => false)).toEqual({ shown: all, hidden: null });
  });
});

describe('seating', () => {
  it('puts the viewing player first and keeps server order for the rest', () => {
    const g = base().game!;
    const [a, b] = g.players;
    expect(seating(g, b!.playerId).me?.playerId).toBe(b!.playerId);
    expect(seating(g, b!.playerId).others.map((p) => p.playerId)).toEqual([a!.playerId]);
    expect(seating(g, null).me?.playerId).toBe(a!.playerId);
  });
});

describe('findCard (card links)', () => {
  it('finds objects on the battlefield, in hand and on the stack; not unknown ids', () => {
    const game = base().game!;
    const goyf = Object.values(game.players[0]!.battlefield).find((p) => p.name === 'Tarmogoyf')!;
    const inHand = Object.values(game.myHand)[0]!;
    const onStack = Object.values(game.stack)[0]!;
    expect(findCard(game, goyf.id)?.name).toBe('Tarmogoyf');
    expect(findCard(game, inHand.id)?.id).toBe(inHand.id);
    expect(findCard(game, onStack.id)?.id).toBe(onStack.id);
    expect(findCard(game, '00000000-0000-0000-0000-00000000000a')).toBeNull();
    expect(findCard(null, goyf.id)).toBeNull();
  });
});

describe('showsPT (CardView.showPT)', () => {
  it('shows P/T for creatures and Vehicles only', () => {
    expect(showsPT({ cardTypes: ['CREATURE'], subTypes: [] } as never)).toBe(true);
    expect(showsPT({ cardTypes: ['ARTIFACT'], subTypes: ['VEHICLE'] } as never)).toBe(true);
    expect(showsPT({ cardTypes: ['LAND'], subTypes: ['ISLAND'] } as never)).toBe(false);
    expect(showsPT({ cardTypes: ['ENCHANTMENT'], subTypes: [] } as never)).toBe(false);
  });
});

describe('shownPT', () => {
  it('takes damage marked off the toughness, as the board shows it', () => {
    expect(shownPT({ power: '3', toughness: '3' }, 1)).toEqual({ power: '3', toughness: '2', damaged: true });
    expect(shownPT({ power: '3', toughness: '3' })).toEqual({ power: '3', toughness: '3', damaged: false });
  });
  it('leaves a toughness it cannot count as it is', () => {
    expect(shownPT({ power: '*', toughness: '*' }, 2)).toEqual({
      power: '*',
      toughness: '*',
      damaged: false,
    });
  });
});
