import { createPortal } from 'react-dom';
import { CardImage } from '@/components/mtg/CardImage';
import { attachGhost, useDeckDrag } from './deckDrag';

/** The dragged card under the pointer, with up to two more behind it for a several-card drag. */
export function DragGhost() {
  const drag = useDeckDrag((s) => s.drag);
  if (!drag) return null;
  const behind = Math.min(drag.ids.length - 1, 2);
  return createPortal(
    <div
      aria-hidden
      // its position is the pointer's, set outside React (deckDrag's placeGhost) so a move never re-renders it
      ref={(el) => {
        attachGhost(el, drag);
      }}
      className="pointer-events-none fixed top-0 left-0 z-[100]"
      style={{ width: drag.width, height: drag.height }}
    >
      {Array.from({ length: behind }, (_, i) => (
        <CardImage
          key={i}
          card={drag.view}
          displayWidth={drag.width}
          shaped
          className="absolute inset-0 size-full shadow-[0_0_0_1px_rgba(0,0,0,0.6)] brightness-75"
          style={{ transform: `translate(${(behind - i) * 6}px, ${(behind - i) * 6}px)` }}
        />
      ))}
      <CardImage
        card={drag.view}
        displayWidth={drag.width}
        shaped
        className="relative size-full shadow-[0_18px_40px_rgba(0,0,0,0.6),0_0_0_1px_rgba(0,0,0,0.5)]"
      />
    </div>,
    document.body,
  );
}
