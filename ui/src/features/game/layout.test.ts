import { describe, expect, it } from 'vitest';
import { CARD_RATIO } from '@/components/mtg/cardGeometry';
import { fitLayout, ITEM_GAP } from './layout';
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
