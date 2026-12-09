/**
 * Wire types shared by server and browser code. Keep this file free of Node/browser-only imports.
 */

/** Every WebSocket frame, in both directions, is JSON with a string `type`. */
export interface WsMessage {
  type: string;
  [key: string]: unknown;
}

/** Path of the game WebSocket endpoint (same host and port as the pages). */
export const WS_PATH = "/ws";
