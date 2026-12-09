import { randomUUID } from "node:crypto";
import { WebSocketServer, type WebSocket } from "ws";
import { AppError } from "../errors";
import type { ServerModule, WsHandler, WsMessage } from "../module";
import type { Connection, Hub } from "./hub";

const MAX_MESSAGE_BYTES = 64 * 1024;

/**
 * WebSocket endpoint: parses JSON frames, dispatches on `type` to module handlers,
 * and replies `{ type: "error", code }` on failure (code is translated client-side).
 */
export function createWsServer(modules: ServerModule[], hub: Hub) {
  const handlers = new Map<string, WsHandler>();
  for (const m of modules) {
    for (const [type, handler] of Object.entries(m.ws ?? {})) {
      if (handlers.has(type)) throw new Error(`Duplicate WebSocket message type "${type}" (module ${m.name})`);
      handlers.set(type, handler);
    }
  }

  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });

  wss.on("connection", (socket: WebSocket) => {
    const conn: Connection = {
      id: randomUUID(),
      state: {},
      send(message) {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
      },
    };

    // Messages from one connection are handled strictly in order.
    let queue = Promise.resolve();
    socket.on("message", (data) => {
      queue = queue.then(() => dispatch(conn, data.toString()));
    });

    socket.on("close", () => {
      queue = queue.then(async () => {
        hub.leaveAll(conn);
        for (const m of modules) {
          try {
            await m.onDisconnect?.(conn);
          } catch (err) {
            console.error(`onDisconnect failed in module ${m.name}`, err);
          }
        }
      });
    });
  });

  async function dispatch(conn: Connection, raw: string): Promise<void> {
    let message: WsMessage;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || typeof (parsed as WsMessage).type !== "string") throw new Error();
      message = parsed as WsMessage;
    } catch {
      conn.send({ type: "error", code: "invalid_message" });
      return;
    }
    const handler = handlers.get(message.type);
    if (!handler) {
      conn.send({ type: "error", code: "unknown_message_type", requestType: message.type });
      return;
    }
    try {
      await handler(conn, message);
    } catch (err) {
      if (err instanceof AppError) {
        conn.send({ type: "error", code: err.code, requestType: message.type });
      } else {
        console.error(`WebSocket handler "${message.type}" failed`, err);
        conn.send({ type: "error", code: "internal_error", requestType: message.type });
      }
    }
  }

  return wss;
}
