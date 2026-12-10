import { describe, expect, it } from 'vitest';
import type { CardView } from '@/bridge/types';
import { cardModes, MODES, placeModes, unavailableReason } from './modePicks';

const charm = {
  rules: [
    "Choose one &mdash;<br>&bull Destroy target artifact.<br>&bull Return target creature to its owner's hand.<br>&bull Draw a card.",
    "<span color='green'><i>Chosen mode: Draw a card.</i></span>",
  ],
} as unknown as CardView;

describe('mode choices', () => {
  it("reads a card's modes from its rules, in order", () => {
    expect(cardModes(charm)).toEqual([
      'Destroy target artifact',
      "Return target creature to its owner's hand",
      'Draw a card',
    ]);
    expect(cardModes(null)).toEqual([]);
  });

  it('finds the modes the server left out, and where the listed ones stand', () => {
    expect(
      placeModes(cardModes(charm), ['Draw a card', "Return target creature to its owner's hand"]),
    ).toEqual({
      order: [2, 1],
      others: [{ index: 0, text: 'Destroy target artifact' }],
    });
    // a listed mode not on the card: the card isn't the one asked about
    expect(placeModes(cardModes(charm), ['Gain 3 life'])).toBeNull();
    expect(placeModes([], ['Draw a card'])).toBeNull();
  });

  it('reads how many modes may and must be chosen', () => {
    expect(MODES.exec('Choose mode (selected 1 of 2, min 2)')?.slice(1)).toEqual(['1', '2', '2']);
    expect(MODES.exec('Choose mode (selected 0 of 5 {P})')?.slice(1, 3)).toEqual(['0', '5']);
  });
});

describe('unavailableReason', () => {
  const rules = (charm as { rules: string[] }).rules;
  it('names what the mode has no target for', () => {
    expect(unavailableReason('Destroy target artifact', rules)).toBe(
      "There's no artifact it can target right now.",
    );
    expect(unavailableReason('Return target creature card from your graveyard to your hand', rules)).toBe(
      "There's no creature card in your graveyard it can target right now.",
    );
    expect(
      unavailableReason('Target creature an opponent controls gets -2/-2 until end of turn', rules),
    ).toBe("There's no creature an opponent controls it can target right now.");
    expect(unavailableReason("Kolaghan's Command deals 2 damage to any target", rules)).toBe(
      'There is nothing it can target right now.',
    );
  });

  it("gives the card's own limit, or says the game doesn't offer it", () => {
    expect(
      unavailableReason('Draw a card', ["Choose one that hasn't been chosen this turn &mdash;"]),
    ).toMatch(/only once/);
    expect(unavailableReason('Draw a card', rules)).toMatch(/doesn't offer it/);
  });
});
