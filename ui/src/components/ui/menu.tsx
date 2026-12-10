/**
 * Menus (dropdown and right-click) with one look: Raycast-style dense rows, icon gutter, shortcut on the right.
 */
import * as Ctx from '@radix-ui/react-context-menu';
import * as Drop from '@radix-ui/react-dropdown-menu';
import clsx from 'clsx';
import { Check, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Kbd } from './primitives';

const content =
  'z-50 min-w-56 overflow-hidden rounded-md bg-bg-2/95 p-1 text-sm text-fg shadow-pop backdrop-blur-md animate-fade-in';
const item =
  'relative flex h-8 cursor-default items-center gap-2.5 rounded-sm px-2 outline-none has-[>[data-slot=icon]]:pl-8 select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-40 data-[highlighted]:bg-white/7 data-[highlighted]:text-fg';
const dangerItem =
  'text-danger data-[highlighted]:bg-danger/15 data-[highlighted]:text-danger [&_[data-slot=icon]]:text-danger';
const icon = 'absolute left-2 flex size-4 items-center justify-center text-fg-2 [&>svg]:size-4';
/** a count beside a label: the Zones tab's dropdown and its items */
export const countChip =
  'tabular rounded-[5px] bg-white/[0.08] px-1.5 text-[11px] leading-[18px] font-semibold text-fg-2';
const separator = 'my-1 h-px bg-line';
const label = 'px-2 pt-1.5 pb-1 text-2xs font-medium tracking-wide text-fg-muted uppercase';

interface ItemProps {
  children: ReactNode;
  icon?: ReactNode;
  shortcut?: string;
  /** how many of something the row holds (a zone's cards), in the same chip as the row's trigger shows it */
  count?: number;
  danger?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
}

interface CheckProps {
  children: ReactNode;
  checked: boolean;
  icon?: ReactNode;
  shortcut?: string;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
}

function ItemBody({
  children,
  icon: glyph,
  shortcut,
  count,
}: Pick<ItemProps, 'children' | 'icon' | 'shortcut' | 'count'>) {
  return (
    <>
      {glyph ? (
        <span data-slot="icon" className={icon}>
          {glyph}
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {count !== undefined ? <span className={clsx(countChip, 'ml-4')}>{count}</span> : null}
      {shortcut ? <Kbd className="ml-4">{shortcut}</Kbd> : null}
    </>
  );
}

/** A submenu's row: its icon, its label, the arrow that opens it. */
function SubBody({ children, icon: glyph }: { children: ReactNode; icon?: ReactNode }) {
  return (
    <>
      {glyph ? (
        <span data-slot="icon" className={icon}>
          {glyph}
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <ChevronRight className="size-4 text-fg-muted" />
    </>
  );
}

/** On/off rows end in a small switch, so the icon gutter stays free for the row's own glyph. */
function CheckBody({
  children,
  checked,
  icon: glyph,
  shortcut,
}: Omit<CheckProps, 'disabled' | 'onCheckedChange'>) {
  return (
    <>
      {glyph ? (
        <span data-slot="icon" className={icon}>
          {glyph}
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {shortcut ? <Kbd className="ml-3">{shortcut}</Kbd> : null}
      <span
        aria-hidden
        className={clsx(
          'relative ml-3 h-4 w-7 shrink-0 rounded-full transition-colors duration-150',
          checked ? 'bg-accent' : 'bg-white/12',
        )}
      >
        <span
          className={clsx(
            'absolute top-0.5 left-0.5 size-3 rounded-full shadow-sm transition-transform duration-150',
            checked ? 'translate-x-3 bg-on-accent' : 'bg-fg-2',
          )}
        />
      </span>
    </>
  );
}

/* ---------------------------------------------------------------- dropdown */

export function DropdownMenu({
  trigger,
  children,
  align = 'end',
  side = 'bottom',
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: 'start' | 'center' | 'end';
  side?: 'top' | 'bottom' | 'left' | 'right';
}) {
  return (
    <Drop.Root modal={false}>
      <Drop.Trigger asChild>{trigger}</Drop.Trigger>
      <Drop.Portal>
        <Drop.Content align={align} side={side} sideOffset={6} className={content}>
          {children}
        </Drop.Content>
      </Drop.Portal>
    </Drop.Root>
  );
}

/**
 * A menu opened at a point (a right-click that the page handles itself, e.g. one menu shared by every card on the
 * table) rather than from a trigger element. Its content carries data-keeps-preview, so choosing from it never counts
 * as a click outside a pinned card preview.
 */
export function PointMenu({
  at,
  onClose,
  label: text,
  children,
}: {
  at: { x: number; y: number } | null;
  onClose: () => void;
  label: string;
  children: ReactNode;
}) {
  return (
    <Drop.Root open={!!at} onOpenChange={(open) => (open ? undefined : onClose())} modal={false}>
      <Drop.Trigger asChild>
        <span
          aria-hidden
          className="pointer-events-none fixed size-0"
          style={{ left: at?.x ?? 0, top: at?.y ?? 0 }}
        />
      </Drop.Trigger>
      <Drop.Portal>
        <Drop.Content
          aria-label={text}
          align="start"
          side="bottom"
          sideOffset={2}
          collisionPadding={8}
          data-keeps-preview=""
          // focus goes back to the table, not to the invisible point it opened at
          onCloseAutoFocus={(e) => e.preventDefault()}
          className={content}
        >
          {children}
        </Drop.Content>
      </Drop.Portal>
    </Drop.Root>
  );
}

export function DropdownItem({ danger, disabled, onSelect, ...body }: ItemProps) {
  return (
    <Drop.Item disabled={disabled} onSelect={onSelect} className={clsx(item, danger && dangerItem)}>
      <ItemBody {...body} />
    </Drop.Item>
  );
}

export function DropdownCheck({ checked, disabled, onCheckedChange, ...body }: CheckProps) {
  return (
    <Drop.CheckboxItem
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
      onSelect={(e) => e.preventDefault()}
      className={item}
    >
      <CheckBody checked={checked} {...body} />
    </Drop.CheckboxItem>
  );
}

export function DropdownSub({
  label: text,
  icon: glyph,
  children,
  disabled,
}: {
  label: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Drop.Sub>
      <Drop.SubTrigger disabled={disabled} className={clsx(item, 'data-[state=open]:bg-white/7')}>
        <SubBody icon={glyph}>{text}</SubBody>
      </Drop.SubTrigger>
      <Drop.Portal>
        <Drop.SubContent sideOffset={4} className={content}>
          {children}
        </Drop.SubContent>
      </Drop.Portal>
    </Drop.Sub>
  );
}

/** A free-form selectable tile (swatch pickers); lay several out in a grid inside a DropdownSub. */
export function DropdownTile({
  children,
  selected,
  onSelect,
  label: text,
}: {
  children: ReactNode;
  selected?: boolean;
  onSelect: () => void;
  label: string;
}) {
  return (
    <Drop.Item
      onSelect={onSelect}
      aria-label={text}
      aria-current={selected || undefined}
      className="group flex cursor-default flex-col gap-1 rounded-sm p-1 outline-none select-none data-[highlighted]:bg-white/7"
    >
      {children}
      <span
        className={clsx(
          'flex items-center gap-1 px-0.5 text-xs',
          selected ? 'font-medium text-fg' : 'text-fg-2 group-data-[highlighted]:text-fg',
        )}
      >
        {text}
        {selected ? <Check className="size-3.5 text-accent" /> : null}
      </span>
    </Drop.Item>
  );
}

export const DropdownSeparator = () => <Drop.Separator className={separator} />;
export const DropdownLabel = ({ children }: { children: ReactNode }) => (
  <Drop.Label className={label}>{children}</Drop.Label>
);

/* ------------------------------------------------------------ context menu */

export function ContextMenu({
  trigger,
  children,
  disabled,
}: {
  trigger: ReactNode;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Ctx.Root modal={false}>
      <Ctx.Trigger asChild disabled={disabled}>
        {trigger}
      </Ctx.Trigger>
      <Ctx.Portal>
        <Ctx.Content className={content}>{children}</Ctx.Content>
      </Ctx.Portal>
    </Ctx.Root>
  );
}

export function ContextItem({ danger, disabled, onSelect, ...body }: ItemProps) {
  return (
    <Ctx.Item disabled={disabled} onSelect={onSelect} className={clsx(item, danger && dangerItem)}>
      <ItemBody {...body} />
    </Ctx.Item>
  );
}

export const ContextSeparator = () => <Ctx.Separator className={separator} />;

export function ContextCheck({ checked, disabled, onCheckedChange, ...body }: CheckProps) {
  return (
    <Ctx.CheckboxItem
      checked={checked}
      disabled={disabled}
      onCheckedChange={onCheckedChange}
      onSelect={(e) => e.preventDefault()}
      className={item}
    >
      <CheckBody checked={checked} {...body} />
    </Ctx.CheckboxItem>
  );
}

export function ContextSub({
  label: text,
  icon: glyph,
  children,
  disabled,
}: {
  label: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <Ctx.Sub>
      <Ctx.SubTrigger disabled={disabled} className={clsx(item, 'data-[state=open]:bg-white/7')}>
        <SubBody icon={glyph}>{text}</SubBody>
      </Ctx.SubTrigger>
      <Ctx.Portal>
        <Ctx.SubContent sideOffset={4} className={content}>
          {children}
        </Ctx.SubContent>
      </Ctx.Portal>
    </Ctx.Sub>
  );
}
