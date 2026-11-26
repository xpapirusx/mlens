import type { KubeObject } from "@shared/types";

/** What the table search box matches. */
export type ResourceSearchField = "name" | "labels" | "annotations";

type Matcher = (text: string) => boolean;

function compile(pattern: string, useRegex: boolean): Matcher {
  if (!pattern) return () => true;
  if (useRegex) {
    try {
      const regex = new RegExp(pattern, "i");
      return (text) => regex.test(text);
    } catch {
      // The input already shows the regex error ring; fall back to the plain
      // substring so the table still gives feedback while the pattern is fixed.
    }
  }
  const needle = pattern.toLowerCase();
  return (text) => text.toLowerCase().includes(needle);
}

/**
 * `key`, `key=value`, `key: value` or `=value` — the first `=` (or a colon
 * followed by whitespace) separates the key pattern from the value pattern. An
 * empty side matches every key/value.
 */
export function parseMetadataSearch(term: string): { key: string; value: string | null } {
  const trimmed = term.trim();
  const equals = trimmed.indexOf("=");
  const colon = /:\s/.exec(trimmed);
  const equalsAt = equals === -1 ? Number.POSITIVE_INFINITY : equals;
  const colonAt = colon ? colon.index : Number.POSITIVE_INFINITY;
  if (equalsAt === Number.POSITIVE_INFINITY && colonAt === Number.POSITIVE_INFINITY) {
    return { key: trimmed, value: null };
  }
  if (colonAt < equalsAt) {
    return { key: trimmed.slice(0, colonAt), value: trimmed.slice(colonAt + 1).trimStart() };
  }
  return { key: trimmed.slice(0, equals), value: trimmed.slice(equals + 1) };
}

/** True when the regex toggle is on but a key or value pattern does not compile. */
export function searchPatternError(
  term: string,
  field: ResourceSearchField,
  useRegex: boolean,
): boolean {
  const trimmed = term.trim();
  if (!trimmed || !useRegex) return false;
  const { key, value } = field === "name" ? { key: trimmed, value: null } : parseMetadataSearch(trimmed);
  try {
    if (key) new RegExp(key);
    if (value) new RegExp(value);
    return false;
  } catch {
    return true;
  }
}

/**
 * Compile the search term once per filter pass. `name` searches the resource
 * name; `labels`/`annotations` search keys and, when the term contains `=`,
 * the matching values too.
 */
export function createResourceSearchMatcher(
  term: string,
  field: ResourceSearchField,
  useRegex: boolean,
): ((object: KubeObject) => boolean) | null {
  const trimmed = term.trim();
  if (!trimmed) return null;
  if (field === "name") {
    const nameMatches = compile(trimmed, useRegex);
    return (object) => nameMatches(String(object.metadata?.name ?? ""));
  }

  const { key, value } = parseMetadataSearch(trimmed);

  // A regex without a separator can span the whole pair: `salt.*gamma` finds
  // `salt.mms.ru/deploy-group=gamma`. Plain substrings without `=`/`:` stay
  // key-only, so a value word does not pull in unrelated resources.
  if (value === null && useRegex) {
    const pairMatches = compile(trimmed, true);
    return (object) => {
      const metadata = field === "labels" ? object.metadata?.labels : object.metadata?.annotations;
      if (!metadata) return false;
      for (const [entryKey, entryValue] of Object.entries(metadata)) {
        if (
          pairMatches(entryKey) ||
          pairMatches(`${entryKey}=${entryValue}`) ||
          pairMatches(`${entryKey}: ${entryValue}`)
        ) {
          return true;
        }
      }
      return false;
    };
  }

  const keyMatches = compile(key, useRegex);
  const valueMatches = value === null ? null : compile(value, useRegex);
  return (object) => {
    const metadata = field === "labels" ? object.metadata?.labels : object.metadata?.annotations;
    if (!metadata) return false;
    for (const [entryKey, entryValue] of Object.entries(metadata)) {
      if (!keyMatches(entryKey)) continue;
      if (valueMatches && !valueMatches(String(entryValue))) continue;
      return true;
    }
    return false;
  };
}
