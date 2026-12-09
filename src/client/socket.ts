"use client";

import { WS_PATH, type WsMessage } from "../shared/protocol";

export type { WsMessage };

/** URL of the game WebSocket on the same host/port that served the page. */
export function socketUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}${WS_PATH}`;
}

export type LiveStatus = "connecting" | "connected" | "reconnecting";

export interface LiveSocket {
  /** Sends a frame if the socket is open; frames sent while disconnected are dropped. */
  send(message: WsMessage): void;
  /** Call once the server has accepted the connection (e.g. sent full state): the next drop retries quickly again. */
  resetBackoff(): void;
  /** Drops the current connection and reconnects after the backoff. */
  reconnect(): void;
  /** Closes for good: no more reconnects. */
  close(): void;
}

/** First retry delay; it doubles after each failed attempt up to the maximum. */
const RETRY_FIRST_MS = 500;
const RETRY_MAX_MS = 10_000;

/**
 * The game socket, reconnecting on its own after a drop. `onOpen` runs on every (re)connect: send
 * `room_join` there, and the server answers with full state, so nothing is lost while disconnected.
 */
export function openLiveSocket(handlers: {
  onOpen(socket: LiveSocket): void;
  onMessage(message: WsMessage): void;
  onStatus(status: LiveStatus): void;
}): LiveSocket {
  let ws: WebSocket | undefined;
  let closed = false;
  let delay = RETRY_FIRST_MS;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;

  const live: LiveSocket = {
    send(message) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
    },
    resetBackoff() {
      delay = RETRY_FIRST_MS;
    },
    reconnect() {
      ws?.close();
    },
    close() {
      closed = true;
      clearTimeout(retryTimer);
      window.removeEventListener("online", retryNow);
      ws?.close();
    },
  };

  function connect() {
    retryTimer = undefined;
    const socket = openSocket(handlers.onMessage);
    ws = socket;
    socket.addEventListener("open", () => {
      handlers.onStatus("connected");
      handlers.onOpen(live);
    });
    socket.addEventListener("close", () => {
      if (closed || ws !== socket) return;
      handlers.onStatus("reconnecting");
      retryTimer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, RETRY_MAX_MS);
    });
  }

  /** The network came back: retry at once instead of waiting out the backoff. */
  function retryNow() {
    if (closed || retryTimer === undefined) return;
    clearTimeout(retryTimer);
    connect();
  }

  window.addEventListener("online", retryNow);
  handlers.onStatus("connecting");
  connect();
  return live;
}

/** Opens one game socket, without reconnecting (see `openLiveSocket`). */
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
