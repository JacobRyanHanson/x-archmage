/**
 * Table surfaces the player can pick from the game menu. Photo tables are Poly Haven CC0 textures, pre-darkened
 * tiles in public/tables (see public/tables/CREDITS.md); colour tables are gradients with a film grain.
 */
import type { TableBackground } from '@/state/prefs';

export interface TableSurface {
  id: TableBackground;
  label: string;
  /** classes for the game root */
  className: string;
}

export const TABLE_SURFACES: TableSurface[] = [
  { id: 'walnut', label: 'Walnut', className: 'table-photo table-walnut' },
  { id: 'tavern', label: 'Tavern', className: 'table-photo table-tavern' },
  { id: 'leather', label: 'Leather', className: 'table-photo table-leather' },
  { id: 'felt', label: 'Felt', className: 'table-photo table-felt-cloth' },
  { id: 'velvet', label: 'Velvet', className: 'table-photo table-velvet' },
  { id: 'stone', label: 'Stone', className: 'table-photo table-slate-stone' },
  { id: 'marble', label: 'Marble', className: 'table-photo table-marble' },
  { id: 'midnight', label: 'Midnight', className: 'table-surface table-slate' },
  { id: 'arcane', label: 'Arcane', className: 'table-surface table-arcane' },
  { id: 'moss', label: 'Moss', className: 'table-surface table-felt' },
  { id: 'ember', label: 'Ember', className: 'table-surface table-ember' },
  {
    id: 'plain',
    label: 'Plain',
    className: 'bg-[radial-gradient(120%_80%_at_50%_45%,#1a1d23_0%,var(--color-bg-0)_70%)]',
  },
];

export function tableSurface(id: TableBackground | undefined): TableSurface {
  return TABLE_SURFACES.find((t) => t.id === id) ?? TABLE_SURFACES[0]!;
}
