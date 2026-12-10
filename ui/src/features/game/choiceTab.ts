import { ListOrdered, MousePointerClick, SquareStack, type LucideIcon } from 'lucide-react';
import type { GameSession } from '@/state/games';

/** the tab, while the game asks for one of its cards: its name and icon, or null when there is nothing to choose */
export function choiceTab(session: GameSession): { label: string; Icon: LucideIcon } | null {
  const dialog = session.dialog;
  if (dialog?.kind === 'pile') return { label: 'Piles', Icon: SquareStack };
  if (dialog?.kind !== 'targetCards') return null;
  return session.options?.queryType === 'PICK_ABILITY'
    ? { label: 'Order abilities', Icon: ListOrdered }
    : { label: 'Choose cards', Icon: MousePointerClick };
}

/**
 * Which choice it is: the cards on offer. The server sends the choice again after every pick (a new message, the
 * picks so far marked), so this stays the same until a different choice comes, and the tab isn't rebuilt per pick.
 */
export function choiceKey(session: GameSession): string | null {
  const dialog = session.dialog;
  if (!choiceTab(session) || !dialog) return null;
  if (dialog.kind === 'pile')
    return [...Object.keys(dialog.pile1 ?? {}), '|', ...Object.keys(dialog.pile2 ?? {})].join(',');
  return dialog.kind === 'targetCards' ? Object.keys(dialog.cards ?? {}).join(',') : null;
}
