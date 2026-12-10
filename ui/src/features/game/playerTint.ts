/** Another player's colour: one of a few tints, picked by their name so it is the same wherever they appear. */

const AVATAR_TINTS = ['#4FA6EE', '#F2694F', '#4DB877', '#A897C2', '#E2B356', '#F0E4C0'];

export function tintFor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return AVATAR_TINTS[Math.abs(hash) % AVATAR_TINTS.length]!;
}
