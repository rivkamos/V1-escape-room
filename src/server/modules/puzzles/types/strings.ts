/**
 * The entries of a JSON value that should be a string array (puzzle data is edited by hand): strings
 * as they are, numbers (e.g. years typed without quotes) as text, anything else dropped.
 */
export function strings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => (typeof v === "string" ? [v] : typeof v === "number" ? [String(v)] : []));
}

/**
 * For the admin screen's `validate` hooks: the entries of a non-empty array whose every entry is a
 * non-blank string or a number (as text), or undefined when any entry would be dropped by `strings`.
 */
export function strictStrings(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const result = strings(value);
  return result.length === value.length && result.every((s) => s.trim() !== "") ? result : undefined;
}
