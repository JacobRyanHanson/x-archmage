/**
 * Table surfaces the player can pick from the game menu: Poly Haven CC0 textures, pre-darkened tiles in public/tables
 * (see public/tables/CREDITS.md), then the player's own pictures.
 */
import type { CSSProperties } from 'react';
import { customTableId, useCustomImages } from '@/state/customImages';
import { BUILT_IN_TABLES, type TableBackground } from '@/state/prefs';

export interface TableSurface {
  id: TableBackground;
  label: string;
  /** classes for the game root */
  className: string;
  /** an uploaded picture's preview tile: the picture itself (the game's table takes it from the root) */
  style?: CSSProperties;
}

const LABELS: Record<(typeof BUILT_IN_TABLES)[number], string> = {
  walnut: 'Walnut',
  tavern: 'Tavern',
  rosewood: 'Rosewood',
  cherry: 'Cherry',
  oak: 'Oak',
  smoked: 'Smoked',
  herringbone: 'Herringbone',
  cedar: 'Cedar',
  barn: 'Barn',
  driftwood: 'Driftwood',
  pine: 'Pine',
  saddle: 'Saddle',
};

/** the built-in surfaces: one tile each in public/tables (.table-<id>) */
export const TABLE_SURFACES: TableSurface[] = BUILT_IN_TABLES.map((id) => ({
  id,
  label: LABELS[id],
  className: `table-photo table-${id}`,
}));

/** the surfaces to offer: the built-in ones, then the player's own pictures (Preferences → Display) */
export function useTableSurfaces(): TableSurface[] {
  const tables = useCustomImages((s) => s.table);
  return [
    ...TABLE_SURFACES,
    ...tables.map((t, i) => ({
      id: customTableId(t.id),
      label: tables.length > 1 ? `Your picture ${i + 1}` : 'Your picture',
      className: 'table-custom',
      style: { '--custom-table-img': `url("${t.url}")` } as CSSProperties,
    })),
  ];
}

export function tableSurface(id: TableBackground | undefined): TableSurface {
  if (id?.startsWith('custom:')) return { id, label: 'Your picture', className: 'table-custom' };
  return TABLE_SURFACES.find((t) => t.id === id) ?? TABLE_SURFACES[0]!;
}
