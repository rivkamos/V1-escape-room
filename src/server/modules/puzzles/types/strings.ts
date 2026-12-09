/**
 * The entries of a JSON value that should be a string array (puzzle data is edited by hand): strings
 * as they are, numbers (e.g. years typed without quotes) as text, anything else dropped.
 */
export function strings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((v) => (typeof v === "string" ? [v] : typeof v === "number" ? [String(v)] : []));
}
