import { create } from 'zustand';
import { cards } from '@/bridge/client';
import type { CardView } from '@/bridge/types';

/** SubType enum name → printed name ("URZAS" → "Urza's"), loaded once from the bridge. */
const useSubTypeNames = create<{ names: Record<string, string>; loaded: boolean }>()(() => ({
  names: {},
  loaded: false,
}));

export function loadSubTypeNames(): void {
  if (useSubTypeNames.getState().loaded) return;
  useSubTypeNames.setState({ loaded: true });
  cards<Record<string, string>>('getSubTypeNames')
    .then((names) => useSubTypeNames.setState({ names }))
    .catch(() => useSubTypeNames.setState({ loaded: false }));
}

export const titleCase = (value: string) =>
  value
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');

/** a SubType enum name's printed name, once the names have loaded (until then, the enum name title-cased) */
export function useSubTypeName(): (sub: string) => string {
  const names = useSubTypeNames((s) => s.names);
  return (sub) => names[sub] ?? titleCase(sub);
}

/** "Legendary Creature — Elf Druid", built from the server's live (possibly modified) types. */
export function useTypeLine(card: Pick<CardView, 'superTypes' | 'cardTypes' | 'subTypes'> | null): string {
  const names = useSubTypeNames((s) => s.names);
  if (!card) return '';
  const left = [...(card.superTypes ?? []), ...(card.cardTypes ?? [])].map(titleCase).join(' ');
  const right = (card.subTypes ?? []).map((sub) => names[sub] ?? titleCase(sub)).join(' ');
  return right ? `${left} — ${right}` : left;
}
