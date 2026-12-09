import * as RadixDialog from '@radix-ui/react-dialog';
import * as RadixSelect from '@radix-ui/react-select';
import * as RadixSwitch from '@radix-ui/react-switch';
import * as RadixTooltip from '@radix-ui/react-tooltip';
import clsx, { type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';
import { Check, ChevronDown, LoaderCircle, X } from 'lucide-react';
import {
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ComponentProps,
  type InputHTMLAttributes,
  type ReactNode,
  type Ref,
  type ThHTMLAttributes,
} from 'react';
import { sectionLabel } from './classes';

/* ------------------------------------------------------------------ Button */

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
type ButtonSize = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';

/** clsx + conflict resolution, so a caller's `rounded-full` or `h-10` beats a component's default. */
const twMerge = extendTailwindMerge({ extend: { theme: { text: ['2xs'] } } });
export function cx(...classes: ClassValue[]): string {
  return twMerge(clsx(classes));
}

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
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading,
  className,
  children,
  disabled,
  type = 'button',
  ref,
  ...props
}: ButtonProps) {
  return (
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
}

/* ------------------------------------------------------------------ Inputs */

const fieldBase =
  'w-full rounded-sm bg-bg-0/60 px-3 text-sm text-fg placeholder:text-fg-muted shadow-[inset_0_0_0_1px_var(--color-line-strong)] transition-shadow duration-150 outline-none focus:shadow-[inset_0_0_0_1px_var(--color-accent),0_0_0_3px_rgb(226_179_86/0.15)] disabled:opacity-50';

export function Input({
  className,
  ref,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input ref={ref} className={cx(fieldBase, 'h-9', className)} {...props} />;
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
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  placeholder,
  className,
  disabled,
  ariaLabel,
}: {
  value: T | undefined;
  onChange: (value: T) => void;
  options: SelectOption<T>[];
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    // always controlled: "" (nothing chosen yet, e.g. while the options load) shows the placeholder
    <RadixSelect.Root value={value ?? ''} onValueChange={(v) => onChange(v as T)} disabled={disabled}>
      <RadixSelect.Trigger
        aria-label={ariaLabel}
        className={cx(
          fieldBase,
          'flex h-9 items-center justify-between gap-2 text-left [&>span:first-child]:truncate',
          className,
        )}
      >
        <RadixSelect.Value placeholder={placeholder} />
        <RadixSelect.Icon>
          <ChevronDown className="size-4 text-fg-muted" />
        </RadixSelect.Icon>
      </RadixSelect.Trigger>
      <RadixSelect.Portal>
        <RadixSelect.Content
          position="popper"
          sideOffset={6}
          className="z-50 max-h-[min(24rem,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] animate-fade-in overflow-hidden rounded-md bg-bg-2 shadow-pop"
        >
          <RadixSelect.Viewport className="p-1">
            {options.map((option) => (
              <RadixSelect.Item
                key={option.value}
                value={option.value}
                className="relative flex cursor-pointer items-center gap-2 rounded-sm py-1.5 pr-8 pl-2.5 text-sm text-fg-2 outline-none data-[highlighted]:bg-white/6 data-[highlighted]:text-fg data-[state=checked]:text-fg"
              >
                <span className="flex flex-col">
                  <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
                  {option.hint ? <span className="text-xs text-fg-muted">{option.hint}</span> : null}
                </span>
                <RadixSelect.ItemIndicator className="absolute right-2">
                  <Check className="size-4 text-accent" />
                </RadixSelect.ItemIndicator>
              </RadixSelect.Item>
            ))}
          </RadixSelect.Viewport>
        </RadixSelect.Content>
      </RadixSelect.Portal>
    </RadixSelect.Root>
  );
}

/* ------------------------------------------------------------------ Switch */

export function Switch({
  checked,
  onChange,
  disabled,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <RadixSwitch.Root
      checked={checked}
      onCheckedChange={onChange}
      disabled={disabled}
      aria-label={ariaLabel}
      className="relative h-5 w-9 shrink-0 cursor-pointer rounded-full bg-bg-4 shadow-[inset_0_0_0_1px_var(--color-line)] transition-colors duration-150 disabled:opacity-50 data-[state=checked]:bg-accent"
    >
      <RadixSwitch.Thumb className="block size-4 translate-x-0.5 rounded-full bg-fg shadow transition-transform duration-150 ease-[var(--ease-standard)] data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-on-accent" />
    </RadixSwitch.Root>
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
  options: { value: T; label: ReactNode; disabled?: boolean }[];
  size?: 'sm' | 'md';
}) {
  return (
    <div
      role="radiogroup"
      className="inline-flex rounded-sm bg-bg-0/60 p-0.5 shadow-[inset_0_0_0_1px_var(--color-line)]"
    >
      {options.map((option) => (
        <button
          key={option.value}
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
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: 'sm' | 'md' | 'lg' | 'xl';
  dismissible?: boolean;
}) {
  const widths = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' };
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
          <div className="flex items-start justify-between gap-4 px-6 pt-5 pb-1">
            <div className="flex flex-col gap-1">
              <RadixDialog.Title className="text-lg font-semibold text-fg">{title}</RadixDialog.Title>
              {description ? (
                <RadixDialog.Description className="text-sm text-fg-2">{description}</RadixDialog.Description>
              ) : (
                <RadixDialog.Description className="sr-only">{title}</RadixDialog.Description>
              )}
            </div>
            {dismissible ? (
              <RadixDialog.Close asChild>
                <Button variant="ghost" size="icon-sm" aria-label="Close">
                  <X className="size-4" />
                </Button>
              </RadixDialog.Close>
            ) : null}
          </div>
          {children ? (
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
  const truncated = () => {
    const el = trigger.current;
    return !!el && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1);
  };
  return (
    <RadixTooltip.Root
      {...(whenTruncated ? { open, onOpenChange: (next: boolean) => setOpen(next && truncated()) } : {})}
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
            title
              ? clsx(
                  wide ? 'w-[26rem]' : 'w-64',
                  'rounded-lg bg-bg-1 p-3 shadow-[inset_0_0_0_1px_var(--color-line),0_12px_32px_rgb(0_0_0/0.55)]',
                )
              : 'flex max-w-xs items-center gap-2 rounded-sm bg-bg-3 px-2.5 py-1.5 text-xs shadow-pop',
          )}
        >
          {title ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <span className="font-display text-[14px] leading-tight font-semibold">{title}</span>
                {shortcut ? <Kbd>{shortcut}</Kbd> : null}
              </div>
              <div className="mt-1.5 text-[12.5px] leading-snug text-fg-2">{content}</div>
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
      className={clsx(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-[4px] bg-bg-0/70 px-1 font-mono text-[10px] font-medium text-fg-2 shadow-[inset_0_-1px_0_var(--color-line-strong),inset_0_0_0_1px_var(--color-line)]',
        className,
      )}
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
