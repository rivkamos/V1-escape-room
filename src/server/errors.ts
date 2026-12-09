import type { ErrorCode } from "../texts";

export type { ErrorCode };

/**
 * Throw from route or WebSocket handlers to send an error to the client.
 *
 * `code` must be a key of `texts.errors` (src/texts/he.ts): the client turns it into user-facing
 * text, and the server never sends Hebrew strings. Add the key there when you add a new code.
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
  ) {
    super(code);
    this.name = "AppError";
  }
}

/** Maps a thrown value to the error code sent to the client; unexpected errors are logged. */
export function errorToClient(err: unknown, context: string): { status: number; code: ErrorCode } {
  if (err instanceof AppError) return { status: err.status, code: err.code };
  console.error(`${context} failed`, err);
  return { status: 500, code: "internal_error" };
}
