/** "1 land", "3 lands": a count with its noun, plural when it isn't one */
export const plural = (n: number, noun: string, many = `${noun}s`) => `${n} ${n === 1 ? noun : many}`;
