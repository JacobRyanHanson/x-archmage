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

/**
 * A game log line about a rollback (GameImpl.rollbackTurns, GameController's denial), as the notifications put it: the
 * server says nothing else when one is accepted, and every player's game changes. Null for any other line.
 */
export function rollbackNote(message: string): string | null {
  const plain = message.replace(/<[^>]*>/g, '');
  const back = /Player request: Rolling back to start of turn (\d+)/.exec(plain);
  if (back) return `Rolled back to the start of turn ${back[1]}`;
  const denied = /Rollback request denied by (.+)$/.exec(message);
  if (denied) return `${denied[1]} denied the rollback`;
  const cannot = /It's not possible to rollback (\d+) turn/.exec(plain);
  if (cannot) return `Couldn't roll back ${cannot[1]} turn${cannot[1] === '1' ? '' : 's'}`;
  return null;
}
