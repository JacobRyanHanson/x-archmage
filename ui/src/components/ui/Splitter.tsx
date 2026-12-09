/**
 * A draggable divider between two panes of a flex container. It reports the first pane's share of the container
 * (0-1); the panes size themselves from it. Drag it, use the arrow keys when it has focus, or double-click it to
 * go back to the default. It draws the 1px line between the panes itself, over a wider grab area.
 */
import clsx from 'clsx';
import { useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Tooltip } from './primitives';

export function Splitter({
  direction,
  value,
  onChange,
  defaultValue,
  min = 0.15,
  max = 0.85,
  label,
}: {
  /** rows: the panes are stacked and the divider moves up and down; columns: side by side, left and right */
  direction: 'rows' | 'columns';
  value: number;
  onChange: (value: number) => void;
  defaultValue: number;
  min?: number;
  max?: number;
  label: string;
}) {
  const [dragging, setDragging] = useState(false);
  const rows = direction === 'rows';
  const clamp = (v: number) => Math.min(max, Math.max(min, v));

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const handle = event.currentTarget;
    const box = handle.parentElement?.getBoundingClientRect();
    if (!box) return;
    event.preventDefault(); // no text selection while dragging
    handle.setPointerCapture(event.pointerId);
    setDragging(true);
    const move = (e: globalThis.PointerEvent) =>
      onChange(clamp(rows ? (e.clientY - box.top) / box.height : (e.clientX - box.left) / box.width));
    const end = () => {
      setDragging(false);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 0.1 : 0.02;
    const back = rows ? 'ArrowUp' : 'ArrowLeft';
    const forward = rows ? 'ArrowDown' : 'ArrowRight';
    if (event.key === back) onChange(clamp(value - step));
    else if (event.key === forward) onChange(clamp(value + step));
    else if (event.key === 'Home') onChange(min);
    else if (event.key === 'End') onChange(max);
    else return;
    event.preventDefault();
  };

  return (
    <Tooltip content="Drag to resize; double-click to reset">
      <div
        role="separator"
        aria-label={label}
        aria-orientation={rows ? 'horizontal' : 'vertical'}
        aria-valuemin={Math.round(min * 100)}
        aria-valuemax={Math.round(max * 100)}
        aria-valuenow={Math.round(value * 100)}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
        onDoubleClick={() => onChange(defaultValue)}
        className={clsx(
          // a wide grab area that takes no room: 9px, pulled 4px into each pane
          'group relative z-10 flex shrink-0 touch-none items-center justify-center outline-none',
          rows ? '-my-1 h-[9px] w-full cursor-row-resize' : '-mx-1 h-full w-[9px] cursor-col-resize',
        )}
      >
        <span
          aria-hidden
          className={clsx(
            'transition-colors',
            // a line, thicker while it's grabbed or pointed at
            rows
              ? clsx('w-full', dragging ? 'h-0.5' : 'h-px group-hover:h-0.5')
              : clsx('h-full', dragging ? 'w-0.5' : 'w-px group-hover:w-0.5'),
            dragging ? 'bg-accent' : 'bg-line group-hover:bg-accent/70 group-focus-visible:bg-accent',
          )}
        />
      </div>
    </Tooltip>
  );
}
