import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import type pg from "pg";
import type { Clock } from "./clock";
import type { Config } from "./config";
import { createApiHandler } from "./http/router";
import type { AppContext } from "./module";
import { WS_PATH } from "../shared/protocol";
import { allModules } from "./modules";
import { Hub } from "./ws/hub";
import { createWsServer } from "./ws/server";

export interface AppDeps {
  db: pg.Pool;
  clock: Clock;
  config: Config;
  /** Next.js handlers. Omitted in tests: only `/api/*` and `/ws` are served then. */
  next?: {
    handle(req: IncomingMessage, res: ServerResponse): Promise<void>;
    upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void>;
  };
}

/** One HTTP server on one port: `/api/*` → module routes, `/ws` → WebSocket, everything else → Next.js. */
export function createApp(deps: AppDeps) {
  const hub = new Hub();
  const ctx: AppContext = {
    db: deps.db,
    clock: deps.clock,
    config: deps.config,
    hub,
    async roomJoined(conn, member) {
      for (const m of modules) await m.onRoomJoin?.(conn, member);
    },
    async roomFinished(roomId) {
      // The game is already over: one module's failure must neither fail the solve nor stop the others.
      for (const m of modules) {
        try {
          await m.onRoomFinished?.(roomId);
        } catch (err) {
          console.error(`onRoomFinished of module ${m.name} failed`, err);
        }
      }
    },
  };
  const modules = allModules.map((factory) => factory(ctx));
  const handleApi = createApiHandler(modules.flatMap((m) => m.routes ?? []));
  const ws = createWsServer(modules, hub);

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      void handleApi(req, res, url);
    } else if (deps.next) {
      deps.next.handle(req, res).catch((err) => {
        console.error("Next.js handler failed", err);
        if (!res.headersSent) res.writeHead(500).end();
      });
    } else {
      res.writeHead(404).end();
    }
  });

  server.on("upgrade", (req, socket, head) => {
    const { pathname } = new URL(req.url ?? "/", "http://localhost");
    if (pathname === WS_PATH) {
      ws.handleUpgrade(req, socket, head);
    } else if (deps.next && pathname.startsWith("/_next/")) {
      // Next.js dev server uses a WebSocket (/_next/hmr) for hot reload.
      deps.next.upgrade(req, socket, head).catch(() => socket.destroy());
    } else {
      socket.destroy();
    }
  });

  return {
    ctx,
    server,
    /** Starts every module (awaits each `start`), then listens. */
    async listen(port: number, host?: string): Promise<AddressInfo> {
      for (const m of modules) await m.start?.();
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve(server.address() as AddressInfo));
      });
    },
    async close(): Promise<void> {
      for (const m of modules) await m.stop?.();
      // Waits for every connection's onDisconnect, so the caller can safely close the database.
      await ws.close();
      const closed = new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
      server.closeAllConnections();
      await closed;
    },
  };
}

export type App = ReturnType<typeof createApp>;
