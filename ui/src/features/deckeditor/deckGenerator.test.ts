import { describe, expect, it } from 'vitest';
import { colorSymbols, COLOR_CHOICES, rebalance, type Ratio } from './deckGenerator';

describe('generator colours', () => {
  it('lists the old chooser in order and shows symbols', () => {
    expect(COLOR_CHOICES).toHaveLength(28);
    expect(COLOR_CHOICES.slice(0, 6)).toEqual(['u', 'r', 'b', 'g', 'w', 'x']);
    expect(colorSymbols('bux')).toBe('{B}{U}{X}');
  });
});

describe('ratio sliders', () => {
  const start: Ratio = [38, 21, 41];

  it('takes a rise from the others one point at a time, round-robin', () => {
    const { values, cursor } = rebalance(start, 0, 42, 0);
    expect(values).toEqual([42, 19, 39]);
    expect(values.reduce((a, b) => a + b)).toBe(100);
    // the round-robin carries on where it stopped
    expect(cursor).toBe(0);
    expect(rebalance(values, 0, 43, 2).values).toEqual([43, 19, 38]);
  });

  it('gives a drop back to the others', () => {
    expect(rebalance(start, 2, 37, 0).values).toEqual([40, 23, 37]);
  });

  it('never takes a slider below zero', () => {
    const { values } = rebalance([10, 0, 90], 0, 30, 0);
    expect(values).toEqual([30, 0, 70]);
  });

  it('keeps the moved slider within 0-100', () => {
    expect(rebalance([50, 25, 25], 0, 140, 0).values).toEqual([100, 0, 0]);
  });
});
