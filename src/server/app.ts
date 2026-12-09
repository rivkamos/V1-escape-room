import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Duplex } from "node:stream";
import type pg from "pg";
import type { Clock } from "./clock";
import type { Config } from "./config";
import { createApiHandler } from "./http/router";
import type { AppContext, ModuleFactory } from "./module";
import { allModules } from "./modules";
import { Hub } from "./ws/hub";
import { createWsServer } from "./ws/server";

export const WS_PATH = "/ws";

export interface AppDeps {
  db: pg.Pool;
  clock: Clock;
  config: Config;
  /** Next.js handlers. Omitted in tests: only `/api/*` and `/ws` are served then. */
  next?: {
    handle(req: IncomingMessage, res: ServerResponse): Promise<void>;
    upgrade(req: IncomingMessage, socket: Duplex, head: Buffer): Promise<void>;
  };
  /** Defaults to every registered module (src/server/modules/index.ts). */
  modules?: ModuleFactory[];
}

/** One HTTP server on one port: `/api/*` → module routes, `/ws` → WebSocket, everything else → Next.js. */
export function createApp(deps: AppDeps) {
  const hub = new Hub();
  const ctx: AppContext = { db: deps.db, clock: deps.clock, config: deps.config, hub };
  const modules = (deps.modules ?? allModules).map((factory) => factory(ctx));
  const handleApi = createApiHandler(modules.flatMap((m) => m.routes ?? []));
  const wss = createWsServer(modules, hub);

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
      wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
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
    listen(port: number, host?: string): Promise<AddressInfo> {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, host, () => resolve(server.address() as AddressInfo));
      });
    },
    async close(): Promise<void> {
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      const closed = new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
      server.closeAllConnections();
      await closed;
    },
  };
}

export type App = ReturnType<typeof createApp>;
