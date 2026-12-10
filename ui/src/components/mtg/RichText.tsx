import clsx from 'clsx';
import { ArrowRight, Ban, CircleAlert, CircleCheck, CircleX, MapPin, type LucideIcon } from 'lucide-react';
import { createContext, Fragment, useContext, type ReactNode } from 'react';
import { hoverUnderline } from '@/components/ui/classes';
import { Tooltip } from '@/components/ui/primitives';
import { splitKeywords, symbolHelp } from './glossary';
import { CardLink } from './CardLink';
import { urlDecode } from './cardLinks';

/**
 * Renders XMage text: mana/tap symbols like `{2}{W/U}{T}` become Mana-font glyphs (shape-coded, so color is
 * never the only signal), and the small HTML subset the server uses (b, i, u, br, font color) is rendered safely.
 */

const SYMBOL_RE = /\{([^{}]{1,12})\}/g;

const SPECIAL: Record<string, string> = {
  T: 'tap',
  Q: 'untap',
  '∞': 'infinity',
  '½': '1-2',
  CHAOS: 'chaos',
  PW: 'planeswalker',
  A: 'acorn',
  TK: 'ticket',
};

export function symbolClass(raw: string): string | null {
  const symbol = raw.toUpperCase().trim();
  if (SPECIAL[symbol]) return SPECIAL[symbol];
  const compact = symbol.replace(/\//g, '').toLowerCase();
  if (/^(\d{1,2}|[wubrgcxyzse]|[wubrg2c][wubrgp]|[wubrgc][wubrg]p|h[wubrg])$/.test(compact)) return compact;
  return null;
}

export function ManaSymbol({
  symbol,
  size = 'md',
  shadow = true,
}: {
  symbol: string;
  size?: 'sm' | 'md' | 'lg';
  shadow?: boolean;
}) {
  const cls = symbolClass(symbol);
  if (!cls) return <span className="font-mono text-fg-2">{`{${symbol}}`}</span>;
  return (
    <i
      role="img"
      aria-label={`{${symbol}}`}
      className={clsx(
        'ms ms-cost shrink-0',
        `ms-${cls}`,
        shadow && 'ms-shadow',
        size === 'sm' && 'text-[0.8em]',
        size === 'lg' && 'text-[1.25em]',
        'mx-[0.04em] align-[-0.12em]',
      )}
    />
  );
}

/** A mana cost like "{2}{U}{U}" or an array of symbols. */
export function ManaCost({
  cost,
  size = 'md',
  className,
}: {
  cost: string | string[] | null | undefined;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const text = Array.isArray(cost) ? cost.join('') : (cost ?? '');
  const symbols = [...text.matchAll(SYMBOL_RE)].map((m) => m[1] ?? '');
  if (!symbols.length) return null;
  return (
    <span className={clsx('inline-flex items-center whitespace-nowrap', className)}>
      {symbols.map((s, i) => (
        <ManaSymbol key={i} symbol={s} size={size} />
      ))}
    </span>
  );
}

export interface TermHint {
  term: ReactNode;
  help: string;
}

/**
 * Where hovered glossary terms report to. The card preview provides one and shows the explanation in its own
 * panel; without a provider a term falls back to a regular tooltip.
 */
export const TermHintContext = createContext<((hint: TermHint | null) => void) | null>(null);

export function HintTarget({ term, help, children }: TermHint & { children: ReactNode }) {
  const report = useContext(TermHintContext);
  if (!report)
    return (
      <Tooltip title={term} content={help}>
        {children}
      </Tooltip>
    );
  return (
    <span onPointerEnter={() => report({ term, help })} onPointerLeave={() => report(null)}>
      {children}
    </span>
  );
}

/** A dotted-underlined term with an explanation on hover (glossary mode). */
export function Term({ help, title, children }: { help: string; title?: ReactNode; children: ReactNode }) {
  return (
    <HintTarget term={title ?? children} help={help}>
      <span className={clsx('cursor-help', hoverUnderline)}>{children}</span>
    </HintTarget>
  );
}

function withKeywords(text: string, keyPrefix: string): ReactNode[] {
  return splitKeywords(text).map((part, i) =>
    typeof part === 'string' ? (
      part
    ) : (
      <Term key={`${keyPrefix}-k${i}`} help={part.help}>
        {part.word}
      </Term>
    ),
  );
}

/**
 * Hint icons: the server puts a bare token before a card hint (HintUtils.HINT_ICON_*, e.g. "ICON_GOOD" + "You
 * control a Desert."), which the old client swapped for a small picture and a space (ManaSymbols).
 */
const HINT_ICONS: Record<string, { icon: LucideIcon; label: string; className: string }> = {
  GOOD: { icon: CircleCheck, label: 'Met', className: 'text-success' },
  BAD: { icon: CircleX, label: 'Not met', className: 'text-danger' },
  RESTRICT: { icon: Ban, label: 'Restriction', className: 'text-danger' },
  REQUIRE: { icon: CircleAlert, label: 'Requirement', className: 'text-warning' },
  DUNGEON_ROOM_CURRENT: { icon: MapPin, label: 'Current room', className: 'text-accent' },
  DUNGEON_ROOM_NEXT: { icon: ArrowRight, label: 'Next room', className: 'text-fg-muted' },
};
const HINT_ICON_RE = /ICON_(GOOD|BAD|RESTRICT|REQUIRE|DUNGEON_ROOM_CURRENT|DUNGEON_ROOM_NEXT)/g;
const TOKEN_RE = new RegExp(`${SYMBOL_RE.source}|${HINT_ICON_RE.source}`, 'g');

function HintIcon({ kind }: { kind: string }) {
  const hint = HINT_ICONS[kind];
  if (!hint) return null;
  const Icon = hint.icon;
  return (
    <>
      <Icon
        role="img"
        aria-label={hint.label}
        className={clsx('inline size-[1.05em] -translate-y-px align-middle', hint.className)}
        strokeWidth={2.25}
      />{' '}
    </>
  );
}

function withSymbols(text: string, keyPrefix: string, glossary = false): ReactNode[] {
  const parts: ReactNode[] = [];
  const pushText = (chunk: string, at: number) =>
    parts.push(...(glossary ? withKeywords(chunk, `${keyPrefix}-${at}`) : [chunk]));
  let last = 0;
  for (const match of text.matchAll(TOKEN_RE)) {
    const index = match.index ?? 0;
    if (index > last) pushText(text.slice(last, index), last);
    last = index + match[0].length;
    if (match[2]) {
      parts.push(<HintIcon key={`${keyPrefix}-${index}`} kind={match[2]} />);
      continue;
    }
    const symbol = match[1] ?? '';
    const glyph = <ManaSymbol key={`${keyPrefix}-${index}`} symbol={symbol} size="sm" />;
    const help = glossary ? symbolHelp(symbol) : null;
    parts.push(
      help ? (
        <HintTarget key={`${keyPrefix}-${index}`} term={glyph} help={help}>
          <span className="cursor-help">{glyph}</span>
        </HintTarget>
      ) : (
        glyph
      ),
    );
  }
  if (last < text.length) pushText(text.slice(last), last);
  return parts;
}

const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'BR', 'FONT', 'SPAN', 'P', 'DIV', 'UL', 'LI']);

function renderNode(node: Node, key: string, glossary: boolean): ReactNode {
  if (node.nodeType === Node.TEXT_NODE)
    return <Fragment key={key}>{withSymbols(node.textContent ?? '', key, glossary)}</Fragment>;
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const element = node as Element;
  const children = Array.from(element.childNodes).map((child, i) =>
    renderNode(child, `${key}.${i}`, glossary),
  );
  if (!ALLOWED.has(element.tagName)) return <Fragment key={key}>{children}</Fragment>;
  switch (element.tagName) {
    case 'BR':
      return <br key={key} />;
    case 'B':
    case 'STRONG':
      return (
        <strong key={key} className="font-semibold text-fg">
          {children}
        </strong>
      );
    case 'I':
    case 'EM':
      return <em key={key}>{children}</em>;
    case 'U':
      return <u key={key}>{children}</u>;
    case 'FONT': {
      const color = element.getAttribute('color');
      const span = (
        <span key={key} style={color ? { color: tuneColor(color) } : undefined}>
          {children}
        </span>
      );
      // a game object's name (GameLog.getColoredObjectIdName): its card shows on hover
      const objectId = element.getAttribute('object_id');
      if (!objectId) return span;
      const alternative = element.getAttribute('alternative_name');
      return (
        <CardLink
          key={key}
          objectId={objectId}
          name={alternative ? urlDecode(alternative) : (element.textContent ?? '')}
        >
          {span}
        </CardLink>
      );
    }
    case 'P':
    case 'DIV':
      return (
        <span key={key} className="block">
          {children}
        </span>
      );
    case 'UL':
      return (
        <ul key={key} className="ml-4 list-disc">
          {children}
        </ul>
      );
    case 'LI':
      return <li key={key}>{children}</li>;
    default:
      return <span key={key}>{children}</span>;
  }
}

/** XMage's log colors were chosen for a light Swing theme; map the common ones onto our dark palette. */
function tuneColor(color: string): string {
  const named: Record<string, string> = {
    '#ffff00': 'var(--color-accent)',
    yellow: 'var(--color-accent)',
    '#20b2aa': 'var(--color-info)',
    '#00ff00': 'var(--color-success)',
    green: 'var(--color-success)',
    '#ff0000': 'var(--color-danger)',
    red: 'var(--color-danger)',
    '#ffa500': 'var(--color-warning)',
    orange: 'var(--color-warning)',
    '#0000ff': 'var(--color-mtg-u)',
    blue: 'var(--color-mtg-u)',
    black: 'var(--color-fg)',
    '#000000': 'var(--color-fg)',
  };
  return named[color.toLowerCase()] ?? color;
}

const parser = typeof DOMParser === 'undefined' ? null : new DOMParser();

/**
 * XMage writes some entities without their semicolon (`Modes` joins modal choices with `"&bull "`, and a few card
 * texts use `&mdash `). HTML only forgives that for a handful of legacy Latin-1 names, so these would show literally.
 */
const BARE_ENTITY_RE = /&(bull|mdash)(?![\w;])/g;

function parse(domParser: DOMParser, text: string): HTMLElement {
  return domParser.parseFromString(`<body>${text.replace(BARE_ENTITY_RE, '&$1;')}</body>`, 'text/html').body;
}

/**
 * Rendered text by its source: the log and chat redraw the same lines over and over, and parsing their markup each
 * time was most of the cost. React elements are plain descriptions, so one rendering serves every place the text
 * appears. Bounded: the least recently used go first.
 */
const rendered = new Map<string, ReactNode>();
const RENDERED_MAX = 2000;

function render(text: string, glossary: boolean): ReactNode {
  const key = `${glossary ? 'g' : 't'}${text}`;
  const known = rendered.get(key);
  if (known !== undefined) {
    // most recently used last
    rendered.delete(key);
    rendered.set(key, known);
    return known;
  }
  const nodes =
    !parser || !/[<&]/.test(text)
      ? withSymbols(text, 'r', glossary)
      : Array.from(parse(parser, text).childNodes).map((n, i) => renderNode(n, String(i), glossary));
  rendered.set(key, nodes);
  if (rendered.size > RENDERED_MAX) rendered.delete(rendered.keys().next().value!);
  return nodes;
}

/**
 * `self` fills XMage's `{this}` placeholder in card rules with the card's name. `glossary` adds explanation
 * tooltips to rules terms and mana symbols (used where the text can be pointed at, e.g. the pinned preview).
 */
export function RichText({
  text: raw,
  className,
  self,
  glossary = false,
}: {
  text: string | null | undefined;
  className?: string;
  self?: string;
  glossary?: boolean;
}) {
  const text = raw && self ? raw.replaceAll('{this}', self) : raw;
  if (!text) return null;
  return <span className={className}>{render(withoutShortIds(text), glossary)}</span>;
}

/**
 * The game log's short id after a name ("Snapcaster Mage [1a2]", GameLog.getColoredObjectIdName) left off: the name
 * shows its card on hover, which tells two of a name apart.
 */
const withoutShortIds = (text: string) => text.replace(/(<\/font>)\s*\[[0-9a-f]{3}\]/gi, '$1');

/** Strips markup for plain-text contexts (titles, aria labels, search). */
export function plainText(text: string | null | undefined): string {
  if (!text) return '';
  const bare = text.replace(HINT_ICON_RE, '');
  if (!parser) return bare.replace(/<[^>]*>/g, '');
  return parse(parser, bare).textContent ?? '';
}
