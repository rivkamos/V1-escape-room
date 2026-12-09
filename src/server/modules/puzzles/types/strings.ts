/** The strings of a JSON value that should be a string array (puzzle data is edited by hand). */
export function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}
