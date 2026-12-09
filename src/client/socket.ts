"use client";

import { WS_PATH, type WsMessage } from "../shared/protocol";

export type { WsMessage };

/** URL of the game WebSocket on the same host/port that served the page. */
export function socketUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${WS_PATH}`;
}

/** Opens the game socket. Callers own reconnecting; the server sends full state on (re)connect. */
export function openSocket(onMessage: (message: WsMessage) => void): WebSocket {
  const ws = new WebSocket(socketUrl());
  ws.addEventListener("message", (event) => {
    try {
      onMessage(JSON.parse(String(event.data)) as WsMessage);
    } catch {
      // Ignore frames that are not JSON.
    }
  });
  return ws;
}
