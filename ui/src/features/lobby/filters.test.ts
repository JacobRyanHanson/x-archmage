import { describe, expect, it } from 'vitest';
import type { TableView } from '@/bridge/types';
import { filterTables, parseFilters, serializeFilters, sortTables, FILTER_KEYS } from './filters';

const table = (t: Partial<TableView>): TableView =>
  ({
    tableId: t.tableName ?? 'x',
    gameType: 'Two Player Duel',
    deckType: 'Constructed - Modern',
    tableName: 'x',
    controllerName: 'Lyra',
    createTime: '2026-12-08T12:00:00Z',
    tableState: 'WAITING',
    skillLevel: 'CASUAL',
    tableStateText: 'Waiting for players',
    seatsInfo: '1/2',
    rated: false,
    passworded: false,
    ...t,
  }) as TableView;

const all = parseFilters('');

describe('lobby filters', () => {
  it('reads the old persisted string: x on, - off, a missing position on', () => {
    const selected = parseFilters('x-x');
    expect(selected.has('Waiting')).toBe(true);
    expect(selected.has('Active')).toBe(false);
    expect(selected.has('Pioneer')).toBe(true);
    expect(serializeFilters(selected)).toBe('x-' + 'x'.repeat(FILTER_KEYS.length - 2));
  });

  it('matches commander, block and limited tables by their deck validator names', () => {
    const tables = [
      table({ tableName: 'edh', gameType: 'Commander Free For All', deckType: 'Commander' }),
      table({ tableName: 'brawl', gameType: 'Free For All', deckType: 'Brawl' }),
      table({ tableName: 'block', deckType: 'Constructed - Amonkhet Block' }),
      table({ tableName: 'draft', gameType: 'Booster Draft Elimination', deckType: 'Limited' }),
    ];
    expect(filterTables(tables, all, []).map((t) => t.tableName)).toEqual(['edh', 'brawl', 'block', 'draft']);
  });

  it('ORs inside a group, ANDs groups, and an empty group shows nothing', () => {
    const tables = [
      table({ tableName: 'modern' }),
      table({ tableName: 'legacy', deckType: 'Constructed - Legacy' }),
      table({ tableName: 'dueling', tableStateText: 'Dueling' }),
    ];
    const noModern = new Set(all);
    noModern.delete('Modern');
    expect(filterTables(tables, noModern, []).map((t) => t.tableName)).toEqual(['legacy']);
    const noState = new Set(all);
    noState.delete('Waiting');
    noState.delete('Active');
    expect(filterTables(tables, noState, [])).toEqual([]);
  });

  it('hides password, rated and ignored tables when asked', () => {
    const tables = [
      table({ tableName: 'open' }),
      table({ tableName: 'locked', passworded: true }),
      table({ tableName: 'rated', rated: true }),
      table({ tableName: 'troll', controllerName: 'Troll' }),
    ];
    const open = new Set(all);
    open.delete('Password');
    open.delete('Rated');
    expect(filterTables(tables, open, ['Troll']).map((t) => t.tableName)).toEqual(['open']);
  });

  it('lists tables with free seats first, newest first', () => {
    const sorted = sortTables([
      table({ tableName: 'full', seatsInfo: '2/2', createTime: '2026-12-08T12:30:00Z' }),
      table({ tableName: 'old', createTime: '2026-12-08T11:00:00Z' }),
      table({ tableName: 'new', createTime: '2026-12-08T12:10:00Z' }),
    ]);
    expect(sorted.map((t) => t.tableName)).toEqual(['new', 'old', 'full']);
  });
});
