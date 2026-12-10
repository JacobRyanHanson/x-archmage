import { beforeEach, describe, expect, it } from 'vitest';
import { hiddenOn, useTable } from './table-store';

const ids = ['me', 'a', 'b'];
const others = (id: string) => ids.filter((p) => p !== id);

describe('board filters', () => {
  beforeEach(() => useTable.getState().reset());

  it('hides a kind on one board or on every board', () => {
    const { setBoardFilter } = useTable.getState();
    setBoardFilter('a', 'LAND', true, others('a'));
    setBoardFilter(null, 'TOKEN', true, ids);
    const f = useTable.getState().boardFilters;
    expect(hiddenOn(f, 'a')).toEqual(['TOKEN', 'LAND']);
    expect(hiddenOn(f, 'b')).toEqual(['TOKEN']);
  });

  it('showing a kind on one board that every board hides keeps it hidden on the others', () => {
    const { setBoardFilter } = useTable.getState();
    setBoardFilter(null, 'LAND', true, ids);
    setBoardFilter('a', 'LAND', false, others('a'));
    const f = useTable.getState().boardFilters;
    expect(hiddenOn(f, 'a')).toEqual([]);
    expect(hiddenOn(f, 'me')).toEqual(['LAND']);
    expect(hiddenOn(f, 'b')).toEqual(['LAND']);
  });

  it('shows every card on one board, or on all of them', () => {
    const { setBoardFilter, clearBoardFilters } = useTable.getState();
    setBoardFilter(null, 'LAND', true, ids);
    setBoardFilter('b', 'CREATURE', true, others('b'));
    clearBoardFilters('b', others('b'));
    let f = useTable.getState().boardFilters;
    expect(hiddenOn(f, 'b')).toEqual([]);
    expect(hiddenOn(f, 'a')).toEqual(['LAND']);
    clearBoardFilters(null, ids);
    f = useTable.getState().boardFilters;
    expect(ids.map((id) => hiddenOn(f, id))).toEqual([[], [], []]);
  });
});
