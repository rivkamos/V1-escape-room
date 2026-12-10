import type { IncomingHttpHeaders } from "node:http";
import type pg from "pg";
import type { Clock } from "./clock";
import type { Config } from "./config";
import type { WsMessage } from "../shared/protocol";
import type { Connection, Hub } from "./ws/hub";

/** Everything a module may depend on. Created once per server; tests build it with a FakeClock. */
export interface AppContext {
  db: pg.Pool;
  clock: Clock;
  config: Config;
  hub: Hub;
  /**
   * Runs every module's `onRoomJoin` for a connection that has just (re)joined a room. Called by the
   * rooms module after it sends `room_state`; other modules do not call it.
   */
  roomJoined(conn: Connection, member: RoomMember): Promise<void>;
  /**
   * Runs every module's `onRoomFinished` once a room has solved its last puzzle (issue #13). Called by
   * the puzzles module after it pushed the finished `room_updated`; other modules do not call it.
   */
  roomFinished(roomId: string): Promise<void>;
}

/** The room and player a WebSocket connection belongs to after `room_join` (see modules/rooms/channels.ts). */
export interface RoomMember {
  roomId: string;
  playerId: string;
  /** The room's code, as clients see it. */
  code: string;
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ApiRequest {
  /** Values of `:name` segments in the route path. */
  params: Record<string, string>;
  query: URLSearchParams;
  /**
   * Parsed JSON body, or undefined when there is none. Validate before use. For a route with
   * `rawBody`: the bytes as a Buffer instead (undefined when empty).
   */
  body: unknown;
  headers: IncomingHttpHeaders;
}

export interface ApiResponse {
  /** Defaults to 200. */
  status?: number;
  /** Serialised as JSON. Omit for an empty body. */
  body?: unknown;
  /** Sent as is instead of `body` (e.g. an image), with `headers` added to the response. */
  file?: { contentType: string; data: Buffer; headers?: Record<string, string> };
}

export interface Route {
  method: HttpMethod;
  /** Full path starting with `/api/`, e.g. `/api/rooms/:code/join`. */
  path: string;
  handler(req: ApiRequest): Promise<ApiResponse> | ApiResponse;
  /**
   * Take the body as raw bytes (a Buffer in `req.body`, not parsed as JSON), up to `maxBytes`
   * (more: `body_too_large`, 413). Without it a route takes JSON up to 1 MB.
   */
  rawBody?: { maxBytes: number };
}

export type { WsMessage } from "../shared/protocol";

export type WsHandler = (conn: Connection, message: WsMessage) => Promise<void> | void;

export interface ServerModule {
  name: string;
  routes?: Route[];
  /** Handlers keyed by incoming message `type`. Types must be unique across modules. */
  ws?: Record<string, WsHandler>;
  /** Called when a WebSocket connection closes. */
  onDisconnect?(conn: Connection): Promise<void> | void;
  /**
   * Called when a connection joins or rejoins a room, right after it got `room_state`. Send this
   * connection your module's part of the full state here (e.g. chat history, opened hints).
   */
  onRoomJoin?(conn: Connection, member: RoomMember): Promise<void> | void;
  /**
   * Called once when a room finishes (its last puzzle solved, `rooms.status` now `finished`), after
   * everyone in it got the finished `room_updated`. Push your end-of-game state to the room here.
   */
  onRoomFinished?(roomId: string): Promise<void> | void;
  /**
   * Called once before the server starts listening (e.g. catch-up work after the server slept, then
   * schedule `clock` timers). Awaited. Timers it starts must be cancelled in `stop`.
   */
  start?(): Promise<void> | void;
  /** Called when the server closes (awaited): cancel the timers `start` scheduled and finish work in progress. */
  stop?(): Promise<void> | void;
}

export type ModuleFactory = (ctx: AppContext) => ServerModule;
