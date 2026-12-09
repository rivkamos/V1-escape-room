"use client";

import { useEffect, useRef, useState } from "react";
import type { RoomEntry, RoomStateFrame, RoomUpdatedFrame } from "../shared/rooms";
import { getBrowserId } from "./identity";
import { openLiveSocket, type LiveSocket, type LiveStatus, type WsMessage } from "./socket";

/** room_join errors that retrying cannot fix. Any other error (e.g. internal_error) reconnects. */
const PERMANENT_ERRORS = new Set(["not_in_room", "room_not_found", "room_closed", "invalid_browser_id", "bad_request"]);

export type RoomConnection =
  | { kind: "loading"; status: LiveStatus }
  | { kind: "ready"; entry: RoomEntry; status: LiveStatus }
  /** The browser has no player in this room: it should pick a nickname and join first. */
  | { kind: "not_in_room" }
  /** The server refused the room for good (e.g. room_not_found, room_closed). `code` is an error code. */
  | { kind: "error"; code: string };

/**
 * Live state of the room `code` over the WebSocket: full state on every (re)connect, then pushed
 * updates. `onMessage` sees every frame, for screens that handle their own message types (chat,
 * hints...); `send` sends a frame over the same connection.
 */
export function useRoom(code: string, onMessage?: (message: WsMessage) => void) {
  const [connection, setConnection] = useState<RoomConnection>({ kind: "loading", status: "connecting" });
  const socket = useRef<LiveSocket | null>(null);
  const listener = useRef(onMessage);
  useEffect(() => {
    listener.current = onMessage;
  }, [onMessage]);

  useEffect(() => {
    const browserId = getBrowserId();
    const live = openLiveSocket({
      onOpen(s) {
        s.send({ type: "room_join", code, browserId });
      },
      onStatus(status) {
        // "connected" is shown only once the full state has arrived (see room_state below).
        if (status === "connected") return;
        setConnection((c) => (c.kind === "loading" || c.kind === "ready" ? { ...c, status } : c));
      },
      onMessage(message) {
        if (message.type === "room_state") {
          const { room, player } = message as RoomStateFrame;
          live.resetBackoff();
          setConnection((c) => (c.kind === "loading" || c.kind === "ready" ? { kind: "ready", entry: { room, player }, status: "connected" } : c));
        } else if (message.type === "room_updated") {
          const { room } = message as RoomUpdatedFrame;
          setConnection((c) => (c.kind === "ready" ? { ...c, entry: { ...c.entry, room } } : c));
        } else if (message.type === "room_closed") {
          // Closed after 24 hours without activity: for good, like the room_join error of the same name.
          live.close();
          setConnection({ kind: "error", code: "room_closed" });
        } else if (message.type === "error" && message.requestType === "room_join") {
          const code = String(message.code);
          if (!PERMANENT_ERRORS.has(code)) {
            live.reconnect();
          } else {
            // Retrying cannot help: stop reconnecting and let the screen explain.
            live.close();
            setConnection(code === "not_in_room" ? { kind: "not_in_room" } : { kind: "error", code });
          }
        }
        listener.current?.(message);
      },
    });
    socket.current = live;
    return () => {
      live.close();
      socket.current = null;
    };
  }, [code]);

  return {
    connection,
    send(message: WsMessage) {
      socket.current?.send(message);
    },
  };
}
