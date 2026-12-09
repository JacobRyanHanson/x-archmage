/** "de" / "us" → the country's flag; anything else (world, unknown) → a globe */
export function flagEmoji(code: string): string {
  const cc = (code ?? '').toLowerCase().replace(/\.png$/, '');
  if (!/^[a-z]{2}$/.test(cc)) return '🌐';
  return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}
