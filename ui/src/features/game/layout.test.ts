import { describe, expect, it } from 'vitest';
import { CARD_RATIO } from '@/components/mtg/cardGeometry';
import { fitLayout, footprint, ITEM_GAP, shownMembers, STACK_STEP, TAG_OUT } from './layout';
import type { BattlefieldRows, PermanentGroup } from './model';

const cards = (prefix: string, n: number) =>
  Array.from({ length: n }, (_, i) => {
    const top = { id: `${prefix}${i}`, tapped: false };
    return { key: top.id, top, members: [top], attachments: [] } as unknown as PermanentGroup;
  });

describe('fitLayout', () => {
  // 100 px cards, five to a line
  const width = 100;
  const height = 2 * Math.round((width * CARD_RATIO) / 2);
  const lineWidth = 5 * width + 4 * ITEM_GAP + 8;

  it('gives creatures their own line when that takes no more lines than sharing one', () => {
    // shared, three lands and a creature fill a line and the other creature wraps alone: two lines either way
    const rows: BattlefieldRows = { lands: cards('land', 3), other: [], creatures: cards('creature', 2) };
    expect(fitLayout(rows, width, lineWidth, 2 * height + ITEM_GAP, width)).toEqual({ width, merged: false });
  });

  it('keeps every card on one line when they all fit, even with room for two', () => {
    const rows: BattlefieldRows = { lands: cards('land', 2), other: [], creatures: cards('creature', 2) };
    expect(fitLayout(rows, width, 2 * lineWidth, 3 * height, width)).toEqual({ width, merged: true });
  });

  it('shares a line when separate lines would need more height', () => {
    const rows: BattlefieldRows = { lands: cards('land', 2), other: [], creatures: cards('creature', 2) };
    expect(fitLayout(rows, width, lineWidth, height, width)).toEqual({ width, merged: true });
  });
});

describe('mixed stacks', () => {
  const stack = (tapped: boolean[]) => {
    const members = tapped.map((t, i) => ({ id: `f${i}`, tapped: t }));
    return { key: 'f0', top: members[0], members, attachments: [] } as unknown as PermanentGroup;
  };
  const width = 100;
  const height = 2 * Math.round((width * CARD_RATIO) / 2);

  it('stands as tall as its front card and as wide as a card on its side', () => {
    expect(footprint(stack([false, true]), width)).toEqual({
      w: height + STACK_STEP,
      h: height + STACK_STEP,
    });
    expect(footprint(stack([false, false]), width)).toEqual({
      w: width + STACK_STEP,
      h: height + STACK_STEP,
    });
  });

  it('shows some of each state, the untapped in front', () => {
    const shown = (tapped: boolean[]) => shownMembers(stack(tapped)).map((m) => m.tapped);
    expect(shown([false, false, false, false, false, true])).toEqual([false, false, false, true]);
    expect(shown([false, false, false, true, true, true])).toEqual([false, false, true, true]);
    expect(shown([false, true, true, true, true])).toEqual([false, true, true, true]);
  });
});

describe('keyword tag room', () => {
  const card = (tapped: boolean) => {
    const top = { id: 'k', tapped, rules: ['Flying, vigilance, deathtouch, lifelink'] };
    return { key: 'k', top, members: [top], attachments: [] } as unknown as PermanentGroup;
  };
  const width = 100;
  const height = 2 * Math.round((width * CARD_RATIO) / 2);

  it('keeps room beside an upright card, none beside a tapped one (its tags stick out top and bottom)', () => {
    expect(footprint(card(false), width).w).toBe(width + 2 * TAG_OUT);
    expect(footprint(card(true), width).w).toBe(height);
  });
});
