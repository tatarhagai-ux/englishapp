/** Lowercase, straight apostrophes, no punctuation: only the words themselves are compared. */
function norm(word: string): string {
  return word
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9']/g, "");
}

function split(text: string): string[] {
  // "hi-tech" and "hi tech" are the same words.
  return text.split(/[\s-]+/).filter((w) => norm(w));
}

/**
 * How faithfully a transcript kept what was said: each word it wrote, marked same or not,
 * and how many words it changed, added or dropped (word-level edit distance).
 */
export function wordForWord(
  said: string,
  wrote: string,
): { words: { text: string; same: boolean }[]; changed: number } {
  const a = split(said);
  const b = split(wrote);
  const same = (i: number, j: number) => norm(a[i]) === norm(b[j]);
  // cost[i][j]: edits to turn a[i..] into b[j..]
  const cost = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length; i >= 0; i--) {
    for (let j = b.length; j >= 0; j--) {
      if (i === a.length) cost[i][j] = b.length - j;
      else if (j === b.length) cost[i][j] = a.length - i;
      else if (same(i, j)) cost[i][j] = cost[i + 1][j + 1];
      else cost[i][j] = 1 + Math.min(cost[i + 1][j + 1], cost[i + 1][j], cost[i][j + 1]);
    }
  }
  const words: { text: string; same: boolean }[] = [];
  let i = 0;
  let j = 0;
  while (j < b.length) {
    if (i < a.length && same(i, j)) {
      words.push({ text: b[j++], same: true });
      i++;
    } else if (i < a.length && cost[i][j] === 1 + cost[i + 1][j]) {
      i++; // a word he said that wasn't written
    } else {
      if (i < a.length && cost[i][j] === 1 + cost[i + 1][j + 1]) i++;
      words.push({ text: b[j++], same: false });
    }
  }
  return { words, changed: cost[0][0] };
}
