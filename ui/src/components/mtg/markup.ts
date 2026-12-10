/** Plain-text helpers for XMage text, shared by RichText and wherever its markup has to be read or stripped. */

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

export const HINT_ICON_RE = /ICON_(GOOD|BAD|RESTRICT|REQUIRE|DUNGEON_ROOM_CURRENT|DUNGEON_ROOM_NEXT)/g;

export const parser = typeof DOMParser === 'undefined' ? null : new DOMParser();

/**
 * XMage writes some entities without their semicolon (`Modes` joins modal choices with `"&bull "`, and a few card
 * texts use `&mdash `). HTML only forgives that for a handful of legacy Latin-1 names, so these would show literally.
 */
const BARE_ENTITY_RE = /&(bull|mdash)(?![\w;])/g;

export function parse(domParser: DOMParser, text: string): HTMLElement {
  return domParser.parseFromString(`<body>${text.replace(BARE_ENTITY_RE, '&$1;')}</body>`, 'text/html').body;
}

/** Strips markup for plain-text contexts (titles, aria labels, search). */
export function plainText(text: string | null | undefined): string {
  if (!text) return '';
  const bare = text.replace(HINT_ICON_RE, '');
  if (!parser) return bare.replace(/<[^>]*>/g, '');
  return parse(parser, bare).textContent ?? '';
}
