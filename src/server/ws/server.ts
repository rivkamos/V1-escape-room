import { randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import { errorToClient } from "../errors";
import type { ServerModule, WsHandler, WsMessage } from "../module";
import type { Connection, Hub } from "./hub";

const MAX_MESSAGE_BYTES = 64 * 1024;

/**
 * WebSocket endpoint: parses JSON frames, dispatches on `type` to module handlers,
 * and replies `{ type: "error", code, requestType? }` on failure (code is translated client-side).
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
  /** Per-connection work queues; a connection is removed once its disconnect work has finished. */
  const queues = new Map<Connection, Promise<void>>();

  wss.on("connection", (socket: WebSocket) => {
    const conn: Connection = {
      id: randomUUID(),
      state: {},
      send(message) {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
      },
    };
    // Messages from one connection are handled strictly in order.
    const enqueue = (work: () => Promise<void>) => {
      const next = (queues.get(conn) ?? Promise.resolve()).then(work);
      queues.set(conn, next);
      return next;
    };
    queues.set(conn, Promise.resolve());

    socket.on("message", (data) => void enqueue(() => dispatch(conn, data.toString())));
    socket.on("close", () => {
      void enqueue(async () => {
        hub.leaveAll(conn);
        for (const m of modules) {
          try {
            await m.onDisconnect?.(conn);
          } catch (err) {
            console.error(`onDisconnect failed in module ${m.name}`, err);
          }
        }
      }).then(() => queues.delete(conn));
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
      const { code } = errorToClient(err, `WebSocket handler "${message.type}"`);
      conn.send({ type: "error", code, requestType: message.type });
    }
  }

  return {
    handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
    },
    /** Closes every connection and waits until all pending message and disconnect handlers are done. */
    async close(): Promise<void> {
      const closed = [...wss.clients].map((client) => {
        const done = new Promise<void>((resolve) => client.once("close", () => resolve()));
        client.terminate();
        return done;
      });
      await Promise.all(closed);
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      // Every "close" handler has now queued its disconnect work; wait for it to finish.
      await Promise.all([...queues.values()]);
    },
  };
}
