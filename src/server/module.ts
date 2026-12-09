import type { IncomingHttpHeaders } from "node:http";
import type pg from "pg";
import type { Clock } from "./clock";
import type { Config } from "./config";
import type { Connection, Hub } from "./ws/hub";

/** Everything a module may depend on. Created once per server; tests build it with a FakeClock. */
export interface AppContext {
  db: pg.Pool;
  clock: Clock;
  config: Config;
  hub: Hub;
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ApiRequest {
  /** Values of `:name` segments in the route path. */
  params: Record<string, string>;
  query: URLSearchParams;
  /** Parsed JSON body, or undefined when there is none. Validate before use. */
  body: unknown;
  headers: IncomingHttpHeaders;
}

export interface ApiResponse {
  /** Defaults to 200. */
  status?: number;
  /** Serialised as JSON. Omit for an empty body. */
  body?: unknown;
}

export interface Route {
  method: HttpMethod;
  /** Full path starting with `/api/`, e.g. `/api/rooms/:code/join`. */
  path: string;
  handler(req: ApiRequest): Promise<ApiResponse> | ApiResponse;
}

/** Every WebSocket frame, in both directions, is JSON with a string `type`. */
export interface WsMessage {
  type: string;
  [key: string]: unknown;
}

export type WsHandler = (conn: Connection, message: WsMessage) => Promise<void> | void;

export interface ServerModule {
  name: string;
  routes?: Route[];
  /** Handlers keyed by incoming message `type`. Types must be unique across modules. */
  ws?: Record<string, WsHandler>;
  /** Called when a WebSocket connection closes. */
  onDisconnect?(conn: Connection): Promise<void> | void;
}

export type ModuleFactory = (ctx: AppContext) => ServerModule;
