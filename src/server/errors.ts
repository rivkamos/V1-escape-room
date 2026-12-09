/**
 * Throw from route or WebSocket handlers to send an error to the client.
 *
 * `code` is a stable snake_case identifier (e.g. "room_not_found"). The client turns it into
 * user-facing text via `texts.errors[code]`; the server never sends Hebrew strings in errors.
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
    this.name = "AppError";
  }
}
