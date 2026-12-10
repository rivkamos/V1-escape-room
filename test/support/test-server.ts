import pg from "pg";
import { inject } from "vitest";
import WebSocket from "ws";
import { createApp } from "../../src/server/app";
import { FakeClock } from "../../src/server/clock";
import type { Config } from "../../src/server/config";
import { WS_PATH } from "../../src/shared/protocol";

export interface TestServer {
  baseUrl: string;
  wsUrl: string;
  clock: FakeClock;
  /** Pool on the test database. Use it for fixtures only; assert through HTTP/WebSocket. */
  db: pg.Pool;
  /** fetch() against the server; JSON bodies are encoded for you. */
  request(path: string, init?: { method?: string; body?: unknown; headers?: Record<string, string> }): Promise<Response>;
  connectWs(): Promise<TestSocket>;
  close(): Promise<void>;
}

export interface TestSocket {
  send(message: unknown): void;
  /** Resolves with the next message (optionally the next one of `type`); rejects after `timeoutMs`. */
  next<T = Record<string, unknown>>(type?: string, timeoutMs?: number): Promise<T>;
  close(): Promise<void>;
}

/**
 * Starts the real HTTP + WebSocket server (without Next.js) on a random port,
 * against the migrated test database, with a FakeClock. Truncates all tables first, unless
 * `keepData: true` (keeps an earlier server's rows, to test a server that restarts).
 */
export async function startTestServer(
  options: { clock?: FakeClock; config?: Partial<Config>; keepData?: boolean } = {},
): Promise<TestServer> {
  const db = new pg.Pool({ connectionString: inject("databaseUrl") });
  if (!options.keepData) await resetDatabase(db);
  const clock = options.clock ?? new FakeClock();
  const config: Config = {
    port: 0,
    databaseUrl: inject("databaseUrl"),
    adminPassword: "test-admin-password",
    production: false,
    seedContent: false,
    ...options.config,
  };
  const app = createApp({ db, clock, config });
  const { port } = await app.listen(0, "127.0.0.1");
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}${WS_PATH}`;
  const sockets = new Set<TestSocket>();

  return {
    baseUrl,
    wsUrl,
    clock,
    db,
    request(path, init = {}) {
      const headers: Record<string, string> = { ...init.headers };
      let body: string | undefined;
      if (init.body !== undefined) {
        headers["content-type"] = "application/json";
        body = JSON.stringify(init.body);
      }
      return fetch(baseUrl + path, { method: init.method ?? (body ? "POST" : "GET"), headers, body });
    },
    async connectWs() {
      const socket = await openSocket(wsUrl);
      sockets.add(socket);
      return socket;
    },
    async close() {
      await Promise.all([...sockets].map((s) => s.close()));
      await app.close();
      await db.end();
    },
  };
}

/** Empties every application table (everything except schema_migrations). */
async function resetDatabase(db: pg.Pool): Promise<void> {
  const { rows } = await db.query<{ tablename: string }>(
    "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'",
  );
  if (rows.length === 0) return;
  const tables = rows.map((r) => `"${r.tablename}"`).join(", ");
  await db.query(`TRUNCATE ${tables} RESTART IDENTITY CASCADE`);
}

function openSocket(url: string): Promise<TestSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const inbox: Record<string, unknown>[] = [];
    const waiters: { type?: string; resolve: (m: Record<string, unknown>) => void }[] = [];

    ws.on("message", (data) => {
      const message = JSON.parse(data.toString()) as Record<string, unknown>;
      const i = waiters.findIndex((w) => !w.type || w.type === message.type);
      if (i >= 0) waiters.splice(i, 1)[0]!.resolve(message);
      else inbox.push(message);
    });
    ws.once("error", reject);
    ws.once("open", () =>
      resolve({
        send: (message) => ws.send(JSON.stringify(message)),
        next<T>(type?: string, timeoutMs = 2000) {
          const i = inbox.findIndex((m) => !type || m.type === type);
          if (i >= 0) return Promise.resolve(inbox.splice(i, 1)[0] as T);
          return new Promise<T>((res, rej) => {
            const waiter = { type, resolve: (m: Record<string, unknown>) => (clearTimeout(timer), res(m as T)) };
            const timer = setTimeout(() => {
              waiters.splice(waiters.indexOf(waiter), 1);
              rej(new Error(`No WebSocket message${type ? ` of type "${type}"` : ""} within ${timeoutMs}ms`));
            }, timeoutMs);
            waiters.push(waiter);
          });
        },
        close: () =>
          new Promise<void>((res) => {
            if (ws.readyState === WebSocket.CLOSED) return res();
            ws.once("close", () => res());
            ws.close();
          }),
      }),
    );
  });
}
