/**
 * Archmage: the server's own words, put right where they read oddly. The public servers send them as they are, so the
 * client tidies them as it shows them: a hand is a "hand", not "hand cards".
 */
export function tidyServerText(text: string): string {
  return text
    .replace(/does not allow to request to show hand cards!/, 'does not allow requests to see their hand!')
    .replace(/^You can see already /, 'You can already see ')
    .replace(/hand cards/g, 'hand');
}
