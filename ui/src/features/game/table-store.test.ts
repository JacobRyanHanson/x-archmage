import { beforeEach, describe, expect, it } from 'vitest';
import { hiddenOn, useTable } from './table-store';

const on = (id: string, everywhere: Parameters<typeof hiddenOn>[2] = []) =>
  hiddenOn(useTable.getState().boardFilters, id, everywhere);

describe('board filters', () => {
  beforeEach(() => useTable.getState().reset());

  it('a board hides what every board hides (Preferences) and its own kinds', () => {
    useTable.getState().setBoardFilter('a', 'LAND', true);
    expect(on('a', ['TOKEN'])).toEqual(['TOKEN', 'LAND']);
    expect(on('b', ['TOKEN'])).toEqual(['TOKEN']);
  });

  it('a board can show a kind every board hides, and show every card', () => {
    const { setBoardFilter, showAllOn } = useTable.getState();
    setBoardFilter('a', 'LAND', false);
    expect(on('a', ['LAND'])).toEqual([]);
    expect(on('b', ['LAND'])).toEqual(['LAND']);
    setBoardFilter('a', 'LAND', true);
    setBoardFilter('a', 'CREATURE', true);
    expect(on('a', ['LAND'])).toEqual(['LAND', 'CREATURE']);
    showAllOn('a', on('a', ['LAND']));
    expect(on('a', ['LAND'])).toEqual([]);
  });
});
