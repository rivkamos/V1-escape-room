import { he } from "./he";

/** The active texts. Only Hebrew in phase A. */
export const texts = he;

/** User-facing message for a server error code, with a generic fallback. */
export function errorText(code: string): string {
  return texts.errors[code] ?? texts.errors.internal_error!;
}

export type { Texts } from "./he";
