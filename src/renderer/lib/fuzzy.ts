/**
 * Small case-insensitive fuzzy matcher for command-palette labels. Query
 * characters must appear in the text in order; contiguous runs and word starts
 * score higher. Whitespace in the query is ignored, so `msk prod` finds
 * `msk-prod-1`. This is deliberately dependency-free and cheap enough to run on
 * every keystroke over a few hundred entries.
 */
export interface FuzzyMatch {
  score: number;
  /** Matching character indices in `text`; available for future highlighting. */
  indices: number[];
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

function isWordStart(text: string, index: number): boolean {
  return index === 0 || !WORD_CHAR.test(text[index - 1]);
}

export function fuzzyMatch(text: string, query: string): FuzzyMatch | null {
  const needle = query.toLowerCase().replace(/\s+/g, "");
  if (!needle) return { score: 0, indices: [] };
  const haystack = text.toLowerCase();

  const direct = haystack.indexOf(needle);
  if (direct !== -1) {
    return {
      score:
        1000 +
        (isWordStart(haystack, direct) ? 120 : 0) -
        direct * 2 -
        Math.max(0, haystack.length - needle.length) * 0.1,
      indices: Array.from({ length: needle.length }, (_, offset) => direct + offset),
    };
  }
  if (needle.length < 2) return null;

  let score = 0;
  let at = 0;
  let previous = -2;
  const indices: number[] = [];
  for (let index = 0; index < haystack.length && at < needle.length; index += 1) {
    if (haystack[index] !== needle[at]) continue;
    const contiguous = index === previous + 1;
    score +=
      10 +
      (isWordStart(haystack, index) ? 8 : 0) +
      (contiguous ? 6 : 0) -
      Math.min(Math.max(0, index - previous - 1), 6);
    indices.push(index);
    previous = index;
    at += 1;
  }
  if (at < needle.length) return null;
  score -= Math.max(0, haystack.length - needle.length) * 0.05;
  return { score, indices };
}

/** Highest-scoring match across several searchable fields of one entry. */
export function bestFuzzyMatch(texts: readonly string[], query: string): FuzzyMatch | null {
  let best: FuzzyMatch | null = null;
  for (const text of texts) {
    const match = fuzzyMatch(text, query);
    if (match && (!best || match.score > best.score)) best = match;
  }
  return best;
}
