"use client";

/** Messages exchanged over `/ws`: JSON with a string `type` (mirrors `WsMessage` on the server). */
export interface WsMessage {
  type: string;
  [key: string]: unknown;
}

/** URL of the game WebSocket on the same host/port that served the page. */
export function socketUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws`;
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
