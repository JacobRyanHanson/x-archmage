import * as RadixDialog from '@radix-ui/react-dialog';
import * as RadixPopover from '@radix-ui/react-popover';
import * as RadixSwitch from '@radix-ui/react-switch';
import * as RadixTooltip from '@radix-ui/react-tooltip';
import clsx from 'clsx';
import { Check, ChevronDown, LoaderCircle, X } from 'lucide-react';
import {
  cloneElement,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
  type SyntheticEvent,
  type ThHTMLAttributes,
} from 'react';
import { fuzzyFilter } from '@/lib/fuzzy';
import { cx, disabledLook, hasReason, keyCap, keyCapPlain, sectionLabel } from './classes';

/* ------------------------------------------------------------------ Button */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
type ButtonSize = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    'bg-accent text-on-accent hover:bg-accent-hover shadow-[0_1px_0_rgb(255_255_255/0.25)_inset,0_0_14px_-3px_rgb(226_179_86/0.5)]',
  secondary: 'bg-bg-3 text-fg hover:bg-bg-4 shadow-[inset_0_0_0_1px_var(--color-line-strong)]',
  outline: 'text-fg shadow-[inset_0_0_0_1px_var(--color-line-strong)] hover:bg-bg-3',
  ghost: 'text-fg-2 hover:text-fg hover:bg-white/5',
  danger: 'bg-danger/15 text-danger hover:bg-danger/25 shadow-[inset_0_0_0_1px_rgb(242_109_109/0.35)]',
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 text-xs gap-1.5 rounded-sm',
  md: 'h-9 px-3.5 text-sm gap-2 rounded-sm',
  lg: 'h-11 px-5 text-[15px] gap-2.5 rounded-md',
  icon: 'size-9 rounded-sm',
  'icon-sm': 'size-7 rounded-sm',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  /** while `disabled`: why, shown on hover and focus (the button stays hoverable, looking just as disabled) */
  disabledReason?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  className,
  children,
  disabled,
  disabledReason,
  type = 'button',
  ref,
  ...props
}: ButtonProps) {
  const button = (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cx(
        'inline-flex shrink-0 cursor-pointer items-center justify-center font-medium whitespace-nowrap transition-[background-color,color,box-shadow,transform] duration-150 ease-[var(--ease-standard)] select-none active:translate-y-px disabled:pointer-events-none disabled:opacity-45',
        buttonVariants[variant],
        buttonSizes[size],
        // busy: a spinner in place of the label (kept, hidden, so the button keeps its size), at full strength
        loading && 'relative disabled:opacity-100',
        className,
      )}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <LoaderCircle className="absolute inset-0 m-auto size-5 animate-spin" aria-hidden /> : null}
      <span className={loading ? 'invisible contents' : 'contents'}>{children}</span>
    </button>
  );
  // only busy: the spinner says why
  return <WhyDisabled reason={disabled ? disabledReason : null}>{button}</WhyDisabled>;
}

/* ------------------------------------------------------------------ Disabled, with a reason */

const swallow = (e: SyntheticEvent) => e.preventDefault();
const swallowPress = (e: KeyboardEvent) => {
  if (e.key === 'Enter' || e.key === ' ') e.preventDefault();
};

interface Disableable {
  disabled?: boolean;
  className?: string;
  readOnly?: boolean;
  'aria-disabled'?: boolean | 'true' | 'false';
  onClick?: (e: SyntheticEvent) => void;
  onPointerDown?: (e: SyntheticEvent) => void;
  onMouseDown?: (e: SyntheticEvent) => void;
  onKeyDown?: (e: KeyboardEvent) => void;
}

/**
 * Says why its one child (a button, an input, a switch) is disabled, on hover and focus: while the child is
 * `disabled` and there is a `reason`, it is aria-disabled instead, still hoverable and focusable, its clicks and
 * Enter / Space swallowed and its look unchanged, inside a Tooltip with the reason. Otherwise the child as it is.
 */
export function WhyDisabled({
  reason,
  side,
  children,
}: {
  reason: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  children: ReactElement<Disableable>;
}) {
  if (!children.props.disabled || !hasReason(reason)) return children;
  const field = children.type === 'input' || children.type === 'textarea';
  return (
    <Tooltip content={reason} side={side}>
      {cloneElement(children, {
        disabled: false,
        'aria-disabled': true,
        ...(field ? { readOnly: true } : {}),
        className: disabledLook(children.props.className),
        onClick: swallow,
        // a menu or popover it opens (as a Radix trigger) stays shut: Radix skips a prevented event
        onPointerDown: swallow,
        onMouseDown: undefined,
        onKeyDown: swallowPress,
      })}
    </Tooltip>
  );
}

/**
 * A child that shows its own reason for being disabled (a Button with a disabledReason, a WhyDisabled), so a tooltip
 * around it gives way to that while it is disabled.
 */
function explainsItself(node: ReactNode): boolean {
  if (
    !isValidElement<{
      disabled?: boolean;
      disabledReason?: ReactNode;
      reason?: ReactNode;
      children?: ReactNode;
    }>(node)
  )
    return false;
  const { disabled, disabledReason, reason, children } = node.props;
  if (node.type === WhyDisabled)
    return hasReason(reason) && isValidElement<{ disabled?: boolean }>(children) && !!children.props.disabled;
  return !!disabled && hasReason(disabledReason);
}

/* ------------------------------------------------------------------ Inputs */

const fieldBase =
  'w-full rounded-sm bg-bg-0/60 px-3 text-sm text-fg placeholder:text-fg-muted shadow-[inset_0_0_0_1px_var(--color-line-strong)] transition-shadow duration-150 outline-none focus:shadow-[inset_0_0_0_1px_var(--color-accent),0_0_0_3px_rgb(226_179_86/0.15)] disabled:opacity-50';

export function Input({
  className,
  ref,
  disabledReason,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & {
  ref?: Ref<HTMLInputElement>;
  /** while `disabled`: why, shown on hover and focus */
  disabledReason?: ReactNode;
}) {
  return (
    <WhyDisabled reason={disabledReason}>
      <input ref={ref} className={cx(fieldBase, 'h-9', className)} {...props} />
    </WhyDisabled>
  );
}

export function Field({
  label,
  hint,
  children,
  className,
  inline,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
  inline?: boolean;
}) {
  return (
    <label
      className={clsx(
        inline ? 'flex items-center justify-between gap-4' : 'flex flex-col gap-1.5',
        'text-sm',
        className,
      )}
    >
      <span className="flex flex-col">
        <span className="font-medium text-fg-2">{label}</span>
        {hint && inline ? <span className="text-xs text-fg-muted">{hint}</span> : null}
      </span>
      {children}
      {hint && !inline ? <span className="text-xs text-fg-muted">{hint}</span> : null}
    </label>
  );
}

/* ------------------------------------------------------------------ Select */

export interface SelectOption<T extends string> {
  value: T;
  label: ReactNode;
  hint?: ReactNode;
  /** what a search matches; by default the label and hint where they are text, else the value */
  search?: string;
}

const searchTextOf = (o: SelectOption<string>) =>
  o.search ??
  [typeof o.label === 'string' ? o.label : o.value, typeof o.hint === 'string' ? o.hint : ''].join(' ');

/**
 * A dropdown you type into: the field itself is the search, fuzzy-matching the options (lib/fuzzy), best first, in
 * the list that opens under it. Click or arrow keys open it; the arrows move through the matches, Enter chooses,
 * Esc closes and puts the choice back.
 */
export function Select<T extends string>({
  value,
  onChange,
  options,
  placeholder,
  className,
  disabled,
  disabledReason,
  ariaLabel,
  side,
}: {
  value: T | undefined;
  onChange: (value: T) => void;
  options: SelectOption<T>[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  /** while `disabled`: why, shown on hover */
  disabledReason?: ReactNode;
  ariaLabel?: string;
  /** always open to this side (a field at the screen's foot opens upward), however long the list as you type */
  side?: 'top' | 'bottom';
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLUListElement>(null);
  const field = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const shown = fuzzyFilter(options, query, searchTextOf);
  const current = options.find((o) => o.value === value);
  const show = () => {
    if (open) return;
    setQuery('');
    setActive(Math.max(0, options.indexOf(current!)));
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setQuery('');
  };
  const choose = (option: SelectOption<T>) => {
    close();
    if (option.value !== value) onChange(option.value);
  };
  useEffect(() => {
    if (open) list.current?.querySelector('[data-active]')?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, query]);
  // disabled with a reason: the field takes the pointer, for the reason on hover (a click still does nothing)
  const why = disabled && hasReason(disabledReason);
  const anchor = (
    <RadixPopover.Anchor asChild>
      <div
        ref={field}
        onClick={() => {
          if (disabled) return;
          input.current?.focus();
          show();
        }}
        className={cx(
          fieldBase,
          'relative flex h-9 cursor-text items-center gap-2 focus-within:shadow-[inset_0_0_0_1px_var(--color-accent),0_0_0_3px_rgb(226_179_86/0.15)]',
          disabled && (why ? 'cursor-default opacity-50' : 'pointer-events-none opacity-50'),
          className,
        )}
      >
        {/* the choice shows in the field until you type over it */}
        {query ? null : (
          <span
            aria-hidden
            className={clsx(
              'pointer-events-none absolute inset-y-0 right-8 left-3 flex items-center truncate',
              (!current || open) && 'text-fg-muted',
            )}
          >
            <span className="truncate">{current ? current.label : placeholder}</span>
          </span>
        )}
        <input
          ref={input}
          value={query}
          disabled={disabled}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (!open) return show();
              const step = e.key === 'ArrowDown' ? 1 : -1;
              setActive((i) => Math.min(Math.max(i + step, 0), Math.max(shown.length - 1, 0)));
            } else if (e.key === 'Enter' && open) {
              e.preventDefault();
              if (shown[active]) choose(shown[active]);
            } else if (e.key === 'Tab') close();
          }}
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && shown[active] ? `${id}-${active}` : undefined}
          autoComplete="off"
          spellCheck={false}
          className="h-full min-w-0 flex-1 bg-transparent text-sm text-fg outline-none"
        />
        <ChevronDown
          className={clsx('size-4 shrink-0 text-fg-muted transition-transform', open && 'rotate-180')}
        />
      </div>
    </RadixPopover.Anchor>
  );
  return (
    <RadixPopover.Root open={open} onOpenChange={(next) => (next ? show() : close())}>
      {why ? <Tooltip content={disabledReason}>{anchor}</Tooltip> : anchor}
      <RadixPopover.Portal>
        <RadixPopover.Content
          align="start"
          sideOffset={6}
          side={side}
          avoidCollisions={!side}
          // the typing stays in the field
          onOpenAutoFocus={(e) => e.preventDefault()}
          onInteractOutside={(e) => {
            if (field.current?.contains(e.target as Node)) e.preventDefault();
          }}
          className="z-50 flex max-h-[min(24rem,var(--radix-popover-content-available-height))] max-w-[min(32rem,90vw)] min-w-[max(var(--radix-popover-trigger-width),12rem)] animate-fade-in flex-col overflow-hidden rounded-md bg-bg-2 shadow-pop"
        >
          <ul ref={list} id={`${id}-list`} role="listbox" className="min-h-0 flex-1 overflow-y-auto p-1">
            {shown.length ? null : <li className="px-2.5 py-1.5 text-sm text-fg-muted">No matches</li>}
            {shown.map((option, i) => (
              <li
                key={option.value}
                id={`${id}-${i}`}
                role="option"
                aria-selected={option.value === value}
                data-active={i === active ? '' : undefined}
                // keeps the focus in the field
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(option)}
                onMouseMove={() => setActive(i)}
                className={clsx(
                  'relative flex cursor-pointer items-center gap-2 rounded-sm py-1.5 pr-8 pl-2.5 text-sm',
                  i === active ? 'bg-white/6 text-fg' : option.value === value ? 'text-fg' : 'text-fg-2',
                )}
              >
                {/* a long choice wraps rather than being cut off (a replacement effect's whole rule) */}
                <span className="flex min-w-0 flex-col">
                  <span className="break-words">{option.label}</span>
                  {option.hint ? <span className="text-xs text-fg-muted">{option.hint}</span> : null}
                </span>
                {option.value === value ? <Check className="absolute right-2 size-4 text-accent" /> : null}
              </li>
            ))}
          </ul>
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </RadixPopover.Root>
  );
}

/* ------------------------------------------------------------------ Switch */

export function Switch({
  checked,
  onChange,
  disabled,
  disabledReason,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  /** while `disabled`: why, shown on hover and focus */
  disabledReason?: ReactNode;
  ariaLabel?: string;
}) {
  return (
    <WhyDisabled reason={disabledReason}>
      <RadixSwitch.Root
        checked={checked}
        onCheckedChange={onChange}
        disabled={disabled}
        aria-label={ariaLabel}
        className="relative h-5 w-9 shrink-0 cursor-pointer rounded-full bg-bg-4 shadow-[inset_0_0_0_1px_var(--color-line)] transition-colors duration-150 disabled:opacity-50 aria-checked:bg-accent"
      >
        <RadixSwitch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-fg shadow transition-transform duration-150 ease-[var(--ease-standard)] data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-on-accent" />
      </RadixSwitch.Root>
    </WhyDisabled>
  );
}

/* ------------------------------------------------------------------ Segmented control */

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = 'md',
}: {
  value: T;
  onChange: (value: T) => void;
  /** `reason`: why a disabled option is, shown on hover and focus */
  options: { value: T; label: ReactNode; disabled?: boolean; reason?: ReactNode }[];
  size?: 'sm' | 'md';
}) {
  return (
    <div
      role="radiogroup"
      className="inline-flex rounded-sm bg-bg-0/60 p-0.5 shadow-[inset_0_0_0_1px_var(--color-line)]"
    >
      {options.map((option) => (
        <WhyDisabled key={option.value} reason={option.reason}>
          <button
            type="button"
            role="radio"
            aria-checked={value === option.value}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={clsx(
              'cursor-pointer rounded-[5px] font-medium transition-colors duration-150 disabled:cursor-default disabled:opacity-40',
              size === 'sm' ? 'h-6 px-2 text-xs' : 'h-8 px-3 text-sm',
              value === option.value ? 'bg-bg-3 text-fg shadow-card' : 'text-fg-muted hover:text-fg-2',
            )}
          >
            {option.label}
          </button>
        </WhyDisabled>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ Dialog */

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  width = 'md',
  dismissible = true,
  actions,
  bare = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  dismissible?: boolean;
  /** buttons in the header, before the close button */
  actions?: ReactNode;
  /** the body edge to edge, its own scrolling (a dialog with columns that scroll on their own) */
  bare?: boolean;
}) {
  const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl', '2xl': 'max-w-6xl' };
  return (
    <RadixDialog.Root
      open={open}
      onOpenChange={(next) => (dismissible || next ? onOpenChange(next) : undefined)}
    >
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 animate-fade-in bg-black/55 backdrop-blur-[2px]" />
        <RadixDialog.Content
          data-modal-dialog=""
          onEscapeKeyDown={(e) => (dismissible ? undefined : e.preventDefault())}
          onPointerDownOutside={(e) => (dismissible ? undefined : e.preventDefault())}
          className={clsx(
            'fixed top-1/2 left-1/2 z-50 flex max-h-[88vh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 animate-rise-in flex-col rounded-lg bg-bg-2 shadow-modal focus:outline-none',
            widths[width],
          )}
        >
          <div
            className={clsx(
              'flex justify-between gap-4 px-6',
              bare ? 'items-center border-b border-line py-3.5' : 'items-start pt-5 pb-1',
            )}
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <RadixDialog.Title className="text-lg font-semibold text-fg">{title}</RadixDialog.Title>
              {description ? (
                <RadixDialog.Description className="text-sm text-fg-2">{description}</RadixDialog.Description>
              ) : (
                <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
              )}
            </div>
            {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
            {dismissible ? (
              <RadixDialog.Close asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Close">
                  <X className="size-4" />
                </Button>
              </RadixDialog.Close>
            ) : null}
          </div>
          {children && bare ? (
            <div className="flex min-h-0 flex-1 flex-col">{children}</div>
          ) : children ? (
            // the top padding doubles as a fade, so content scrolled up under the title softens instead of cutting off
            <div className="min-h-0 flex-1 overflow-y-auto [mask-image:linear-gradient(to_bottom,transparent,black_8px)] px-6 pt-2 pb-5">
              {children}
            </div>
          ) : null}
          {footer ? (
            // every dialog's answer buttons split the footer's whole width between them, however short their
            // label (OK, No, Accept…). Anything pushed left with mr-auto, and notes
            // (a count, a checkbox) keep their own size, except in the small dialogs, where everything shares it
            <div
              className={clsx(
                'flex items-center justify-end gap-2 rounded-b-lg border-t border-line bg-bg-1/60 px-6 py-3.5 [&>button]:min-w-24 [&>button:not(.mr-auto)]:flex-1',
                width === 'sm' && '[&>*]:flex-1',
              )}
            >
              {footer}
            </div>
          ) : null}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/* ------------------------------------------------------------------ Tooltip */

/**
 * Two forms: a short label (`content` only, e.g. a button's action) or an explanation card (`title` + `content`)
 * with the term on top and its meaning below, matching the card preview's panels.
 */
export function Tooltip({
  content,
  title,
  children,
  side = 'top',
  shortcut,
  wide = false,
  whenTruncated = false,
}: {
  content: ReactNode;
  title?: ReactNode;
  children: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  shortcut?: string;
  /** a titled tooltip with more to say (a table, a list): twice as wide */
  wide?: boolean;
  /** only while the element's text is cut off (truncate / line-clamp): its full text, as a native title did */
  whenTruncated?: boolean;
}) {
  // typed as the trigger's button; with asChild it is whatever element the child renders
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // disabled, saying why itself: the reason shows in place of this tooltip's text
  if (explainsItself(children)) return children;
  // nothing to say (for now): it stays shut
  const silent = title == null && !hasReason(content);
  // the trigger or any clipping element in it (a button's truncated label) with more text than it shows
  const truncated = () => {
    const el = trigger.current;
    if (!el) return false;
    const cut = (n: Element) => n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1;
    return (
      cut(el) ||
      [...el.querySelectorAll('*')].some((n) => getComputedStyle(n).overflow !== 'visible' && cut(n))
    );
  };
  return (
    <RadixTooltip.Root
      {...(silent
        ? { open: false }
        : whenTruncated
          ? { open, onOpenChange: (next: boolean) => setOpen(next && truncated()) }
          : {})}
    >
      <RadixTooltip.Trigger asChild ref={trigger}>
        {children}
      </RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          sideOffset={6}
          className={clsx(
            'pointer-events-none z-50 animate-fade-in text-fg',
            // both the card preview's panel: dark, a fine edge, a deep shadow
            'rounded-lg bg-bg-1 shadow-[inset_0_0_0_1px_var(--color-line),0_12px_32px_rgb(0_0_0/0.55)]',
            title
              ? clsx(wide ? 'w-[26rem]' : 'w-64', 'p-3')
              : 'flex max-w-xs items-center gap-2 px-3 py-2 text-[12.5px] leading-snug',
          )}
        >
          {title ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <span className="font-display text-[14px] leading-tight font-semibold">{title}</span>
                {shortcut ? <Kbd>{shortcut}</Kbd> : null}
              </div>
              {content == null || content === '' ? null : (
                <div className="mt-1.5 text-[12.5px] leading-snug text-fg-2">{content}</div>
              )}
            </>
          ) : (
            <>
              {content}
              {shortcut ? <Kbd>{shortcut}</Kbd> : null}
            </>
          )}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}

/**
 * A tooltip closes as soon as the pointer leaves what it explains (it never holds the pointer, so it can't cover the
 * next thing you go to click), and clicks go through it.
 */
export function TooltipProvider(props: ComponentProps<typeof RadixTooltip.Provider>) {
  return <RadixTooltip.Provider disableHoverableContent {...props} />;
}

/* ------------------------------------------------------------------ Small atoms */

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      // the same keycap as the buttons' (KeyHint)
      className={clsx(keyCap, keyCapPlain, className)}
    >
      {children}
    </kbd>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <LoaderCircle
      className={clsx('animate-spin text-fg-muted', className ?? 'size-5')}
      aria-label="Loading"
    />
  );
}

/** a small all-caps label over a section (sectionLabel); `className` adds its spacing and layout */
export function SectionTitle({
  as: Tag = 'h3',
  className,
  children,
}: {
  as?: 'h2' | 'h3' | 'h4' | 'div' | 'dt';
  className?: string;
  children: ReactNode;
}) {
  return <Tag className={cx(sectionLabel, className)}>{children}</Tag>;
}

/** a data table's column heading (with tableClass) */
export function Th({ className, children, ...props }: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th className={cx('border-b border-line px-2.5 py-2 text-left', sectionLabel, className)} {...props}>
      {children}
    </th>
  );
}

/** a form's error (or, with `tone="success"`, its good news) as a tinted line */
export function ErrorLine({ error, tone = 'danger' }: { error: ReactNode; tone?: 'danger' | 'success' }) {
  return error ? (
    <p
      role={tone === 'danger' ? 'alert' : 'status'}
      className={clsx(
        'rounded-md px-3 py-2 text-sm',
        tone === 'danger' ? 'bg-danger/10 text-danger' : 'bg-success/10 text-success',
      )}
    >
      {error}
    </p>
  ) : null;
}

/**
 * A yes/no question before something that can't be undone: the question in a small dialog, Cancel (or `cancel`) and
 * the `action` button, which runs `onConfirm` and closes once it is done (a failed save shows its error behind it).
 * `brief`: a one-line body, shown under the title as its description rather than in a body of its own.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  body,
  action,
  cancel = 'Cancel',
  onConfirm,
  brief = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  body: ReactNode;
  action: ReactNode;
  cancel?: ReactNode;
  onConfirm: () => void | Promise<unknown>;
  brief?: boolean;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={brief ? body : undefined}
      width="sm"
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{cancel}</Button>
          <Button
            variant="danger"
            onClick={async () => {
              try {
                await onConfirm();
              } finally {
                onOpenChange(false);
              }
            }}
          >
            {action}
          </Button>
        </>
      }
    >
      {brief ? null : <p className="text-sm leading-relaxed text-fg-2">{body}</p>}
    </Dialog>
  );
}
