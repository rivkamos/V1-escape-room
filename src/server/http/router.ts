import type { IncomingMessage, ServerResponse } from "node:http";
import { AppError } from "../errors";
import type { Route } from "../module";

const MAX_BODY_BYTES = 1_000_000;

interface CompiledRoute {
  route: Route;
  pattern: RegExp;
  keys: string[];
}

function compile(route: Route): CompiledRoute {
  const keys: string[] = [];
  const source = route.path
    .split("/")
    .map((segment) => {
      if (segment.startsWith(":")) {
        keys.push(segment.slice(1));
        return "([^/]+)";
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  return { route, pattern: new RegExp(`^${source}/?$`), keys };
}

/** Builds the handler for `/api/*` requests from every module's routes. */
export function createApiHandler(routes: Route[]) {
  const compiled = routes.map(compile);
  const seen = new Set<string>();
  for (const r of routes) {
    const key = `${r.method} ${r.path}`;
    if (seen.has(key)) throw new Error(`Duplicate route: ${key}`);
    seen.add(key);
  }

  return async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    try {
      const match = findRoute(compiled, req.method ?? "GET", url.pathname);
      if (!match) throw new AppError(404, "not_found");
      const body = await readJsonBody(req);
      const result = await match.route.handler({
        params: match.params,
        query: url.searchParams,
        body,
        headers: req.headers,
      });
      sendJson(res, result.status ?? 200, result.body);
    } catch (err) {
      if (err instanceof AppError) {
        sendJson(res, err.status, { error: { code: err.code } });
      } else {
        console.error("API handler failed", err);
        sendJson(res, 500, { error: { code: "internal_error" } });
      }
    }
  };
}

function findRoute(routes: CompiledRoute[], method: string, pathname: string) {
  for (const c of routes) {
    if (c.route.method !== method) continue;
    const m = c.pattern.exec(pathname);
    if (!m) continue;
    const params: Record<string, string> = {};
    c.keys.forEach((key, i) => {
      params[key] = decodeURIComponent(m[i + 1]!);
    });
    return { route: c.route, params };
  }
  return undefined;
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY_BYTES) throw new AppError(413, "body_too_large");
    chunks.push(chunk as Buffer);
  }
  if (size === 0) return undefined;
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new AppError(400, "invalid_json");
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (body === undefined) {
    res.writeHead(status).end();
    return;
  }
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(payload);
}
