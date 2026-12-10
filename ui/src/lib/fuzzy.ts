/**
 * Fuzzy matching for the searchable lists (every dropdown, the set picker): each word typed must appear in the text
 * in order, though not necessarily together ("mdrn" finds "Modern", "elf/ball" finds "Elves/Ballistic"). Better
 * matches rank first: whole runs over scattered letters, starts of words over middles, earlier over later.
 */

/** where a word may start: the text's start, or after a space or separator */
const BOUNDARY = /[\s/\\\-_.,:;()[\]]/;
const startsWord = (text: string, at: number) => at === 0 || BOUNDARY.test(text[at - 1]!);

/** one typed word against the text (both lower case): its score, or null when its letters aren't all there */
function wordScore(word: string, text: string): number | null {
  const at = text.indexOf(word);
  // the word as it is: far ahead of any scattered match
  if (at >= 0) return 1000 + (startsWord(text, at) ? 500 : 0) - Math.min(at, 200);
  let score = 0;
  let from = 0;
  let previous = -2;
  for (const letter of word) {
    // prefer the letter at a word's start, else its next place
    let i = text.indexOf(letter, from);
    if (i < 0) return null;
    if (i !== previous + 1) {
      for (let j = i; j >= 0 && j < text.length; j = text.indexOf(letter, j + 1)) {
        if (startsWord(text, j)) {
          i = j;
          break;
        }
      }
    }
    score += i === previous + 1 ? 10 : startsWord(text, i) ? 8 : 1;
    previous = i;
    from = i + 1;
  }
  return score - Math.min(previous, 200) / 100;
}

/** how well `query` matches `text`: null for no match, higher for better; an empty query matches everything at 0 */
export function fuzzyScore(query: string, text: string): number | null {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const lower = text.toLowerCase();
  let total = 0;
  for (const word of words) {
    const score = wordScore(word, lower);
    if (score === null) return null;
    total += score;
  }
  return total;
}

/** the items matching `query`, best first (ties keep their order); all of them, in order, for an empty query */
export function fuzzyFilter<T>(items: readonly T[], query: string, textOf: (item: T) => string): T[] {
  if (!query.trim()) return [...items];
  return items
    .map((item, index) => ({ item, index, score: fuzzyScore(query, textOf(item)) }))
    .filter((m): m is { item: T; index: number; score: number } => m.score !== null)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((m) => m.item);
}
