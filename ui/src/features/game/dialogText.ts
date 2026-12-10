/** How the server words a choice: the banners and the answers given for you read it the same way. */

/** a log-style name in the banner's text in the text's own colour (RichText leaves off its short id); its card on hover stays */
export const plainNames = (text: string) => text.replace(/ color=(['"])[^'"]*\1/g, '');

/** "Choose ability to cast<br>Bonecrusher Giant": the question, and what it is about on the line under it */
export function splitMessage(message: string): [string, string | null] {
  const [first, ...rest] = plainNames(message).split(/<br\s*\/?>/i);
  return [first ?? '', rest.length ? rest.join(' ') : null];
}
