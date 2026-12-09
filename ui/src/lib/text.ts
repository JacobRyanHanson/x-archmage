/** the text with its first letter capitalised ("not active" → "Not active"), for labels the server sends lowercase */
export const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "1 land", "3 lands": a count with its noun, plural when it isn't one */
export const plural = (n: number, noun: string, many = `${noun}s`) => `${n} ${n === 1 ? noun : many}`;
