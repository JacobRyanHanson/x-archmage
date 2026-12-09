/**
 * A card's right-click menu, one for the whole table (menuHandler opens it at the pointer): pin the card's preview
 * open, and turn the preview over to the card's other side when it has one (a double-faced card's back, your own
 * face-down card's face, a flip card upside down). Both are for looking only; nothing is sent to the server.
 */
import { FlipHorizontal2, Pin, PinOff } from 'lucide-react';
import { canTurnOver, otherFaceName } from '@/components/mtg/faces';
import { DropdownItem, PointMenu } from '@/components/ui/menu';
import { shortcutOf } from '@/state/hotkeys';
import { useTable } from './table-store';

export function CardMenu() {
  const menu = useTable((s) => s.cardMenu);
  const pinnedHere = useTable((s) => !!menu && s.pinned && s.inspected?.card.id === menu.card.id);
  const turned = useTable((s) => pinnedHere && s.otherSide);
  const close = useTable((s) => s.closeCardMenu);
  if (!menu) return null;
  const { card, anchor } = menu;
  const name = card.displayName || card.name;
  return (
    // a new right-click opens a fresh menu at its own point
    <PointMenu key={`${menu.x},${menu.y}`} at={menu} onClose={close} label={name || 'Card'}>
      {pinnedHere ? (
        <DropdownItem
          icon={<PinOff />}
          shortcut={shortcutOf('pinPreview')}
          onSelect={() => useTable.getState().unpin()}
        >
          Unpin preview
        </DropdownItem>
      ) : (
        <DropdownItem
          icon={<Pin />}
          shortcut={shortcutOf('pinPreview')}
          onSelect={() => useTable.getState().pin(card, { anchor })}
        >
          Pin preview
        </DropdownItem>
      )}
      {canTurnOver(card) ? (
        <DropdownItem
          icon={<FlipHorizontal2 />}
          shortcut={shortcutOf('flipPreview')}
          onSelect={() => useTable.getState().flip(card, { anchor })}
        >
          {turned ? `Flip back to ${name}` : `Flip to ${otherFaceName(card)}`}
        </DropdownItem>
      ) : null}
    </PointMenu>
  );
}
