import { describe, expect, it } from 'vitest';
import { TOUR_STOPS } from './tourStops';

describe('the match tour', () => {
  it('visits each screen once (the tour finds where it is by the key: a repeat sends the next step back)', () => {
    const keys = TOUR_STOPS.map((s) => s.key);
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  });
});
