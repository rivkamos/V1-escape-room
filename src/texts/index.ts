import { he } from "./he";

/** The active texts. Only Hebrew in phase A. */
export const texts = he;

/** Error codes the server may send (`{ error: { code } }` over HTTP, `{ type: "error", code }` over WS). */
export type ErrorCode = keyof typeof he.errors;

/** User-facing message for a server error code, with a generic fallback for unknown codes. */
export function errorText(code: string): string {
  return (texts.errors as Record<string, string>)[code] ?? texts.errors.internal_error;
}

export type { Texts } from "./he";
