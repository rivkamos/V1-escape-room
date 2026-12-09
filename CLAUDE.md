# CLAUDE.md

Online Hebrew escape room. The product spec is `escape-room-spec.md`; read its "Implementation Decisions" and "Testing Decisions" before you start an issue.

## Commands

| What | Command |
| --- | --- |
| Dev server (Next + API + WebSocket, port 3000) | `npm run dev` (needs `DATABASE_URL` in `.env`) |
| Lint | `npm run lint` |
| Typecheck | `npm run typecheck` |
| All tests | `npm test` |
| One test file | `npx vitest run src/server/modules/rooms` |
| Migrate `DATABASE_URL` | `npm run migrate` (`-- --test` for `DATABASE_URL_TEST`) |
| Production build / start | `npm run build` / `npm start` (start migrates first) |

Before you commit, run lint, typecheck and test. All three must pass.

## Layout

```
server.ts                  entry: one Node process serves Next, /api/* and /ws on one port (Render)
migrations/NNNN_name.sql   forward-only SQL migrations
scripts/migrate.ts         migration CLI
src/app/                   Next.js App Router pages (client UI)
src/app/globals.css        theme: CSS variables (--color-*, --font-*, --space-*), .panel, .scene, .ltr
src/client/                browser-side helpers (socket.ts: open /ws; sound.ts: play("correct"); mute.ts: sound-off preference)
public/backgrounds/        hand-authored SVG illustrations (cave entrance + 5 zones, no human figures)
src/shared/protocol.ts     wire types shared by server and browser (WsMessage, WS_PATH)
src/shared/backgrounds.ts  ZONE_IDS, ZoneId, default zone/cave background URLs
src/texts/                 ALL user-facing strings (he.ts)
src/server/
  app.ts                   createApp({ db, clock, config, next? }): HTTP + WS server
  module.ts                AppContext, Route, WsHandler, ServerModule types
  clock.ts                 Clock interface, systemClock, FakeClock
  errors.ts                AppError(status, code: ErrorCode)
  config.ts                env → Config (DATABASE_URL, ADMIN_PASSWORD, PORT, NODE_ENV)
  db/                      pool + migrator
  http/router.ts           /api router (JSON in/out, :params)
  ws/                      WebSocket dispatch + Hub (channels, publish)
  modules/                 one folder per feature, registered in modules/index.ts
    health/  rooms/  puzzles/  hints/  chat/  admin/  stats/  backgrounds/
test/support/              global-setup.ts (embedded Postgres), test-server.ts (helpers)
```

## Modules: where your code goes

Each feature owns one folder under `src/server/modules/` and exports a `ModuleFactory`:

```ts
export const roomsModule: ModuleFactory = ({ db, clock, hub, config }) => ({
  name: "rooms",
  routes: [{ method: "POST", path: "/api/rooms", async handler(req) { return { status: 201, body: {...} }; } }],
  ws: { room_join: async (conn, msg) => { hub.join(conn, `room:${id}`); conn.send({ type: "room_state", ... }); } },
  onDisconnect: async (conn) => { ... },
});
```

- All the module stubs are already registered in `modules/index.ts`. Fill in your own folder and do not edit other modules' folders. If you need something from another module, import its exported functions. Do not copy them.
- Split a module's internals as you like (e.g. `service.ts`, `repo.ts`, `types.ts`), but keep them inside the folder.
- Responsibilities: `rooms` = room lifecycle + game engine (codes, players, progression, game clock, 24h close); `puzzles` = puzzle content, client-safe views, answer checking; answer normalisation is its own pure module at `src/server/answers/` (no routes; create it in the issue that needs it); `hints` = manual + automatic hints; `chat` = messages + word filter; `admin` = password-protected content editing; `stats` = average times / hint rates; `backgrounds` = which illustration each zone shows (`GET /api/backgrounds`).
- Route paths and WS message types must be unique across modules (startup throws on duplicates). Use snake_case WS types prefixed with your module (e.g. `chat_send`, `hint_request`, `room_join`).

## Conventions (must follow)

- **Time**: never use `Date.now()`, `new Date()` or global `setTimeout` in server code. Use `ctx.clock.now()` / `ctx.clock.setTimeout()`. Write timestamps from the clock. Domain time columns have no `DEFAULT now()` (only the migrator's own `schema_migrations.applied_at` does).
- **Errors**: `throw new AppError(404, "room_not_found")`. HTTP sends `{ error: { code } }`. WS sends `{ type: "error", code, requestType }` (`requestType` is omitted when the frame could not be parsed). `code` is typed as `ErrorCode` = keys of `texts.errors` in `src/texts/he.ts`, so add the key there first. The server never sends Hebrew text.
- **UI text**: every user-facing string lives in `src/texts/he.ts`, grouped under your module/screen key. Import `texts` from `src/texts`.
- **Secrets**: never send `puzzles.accepted_answers` (or hint text that has not been unlocked) to the client. Answers are checked on the server only.
- **Privacy**: store only nickname and browser id. Store no names, emails, IPs or user agents.
- **Server is the source of truth**: state lives in Postgres. On (re)connect, send full room state over WS. No polling.
- **Schema changes**: add a new `migrations/NNNN_description.sql` with the next number. Never edit a merged migration. If two branches pick the same number, the later one renumbers on rebase.
- **WS frames**: JSON `{ type: string, ... }` in both directions.
- **RTL / desktop**: `<html lang="he" dir="rtl">` is set in `src/app/layout.tsx`. Use logical CSS (`margin-inline-start`, not `margin-left`).
- **Admin**: the password comes from `config.adminPassword` (`ADMIN_PASSWORD`). It is required in production and undefined disables admin in dev.

## Testing

Tests go through the public seam only: HTTP `/api/*` and the `/ws` WebSocket. They run against a real Postgres with a fake clock. Do not unit-test internals or mock the database. Put tests next to the module: `src/server/modules/<module>/<topic>.test.ts`. Tests of shared server plumbing (router, WS dispatch) sit next to it (`src/server/http/`), still going through HTTP/WS. The only non-seam test is `test/support/fake-clock.test.ts`, which tests the test infrastructure itself.

- `npm test` starts an embedded Postgres (real binaries via `embedded-postgres`, data in `.pg-test-data/`), creates `escape_room_test`, runs all migrations, and stops it at the end. Set `DATABASE_URL_TEST` to use your own Postgres instead. It gets truncated.
- Test files run one at a time (shared DB). `startTestServer()` truncates every table, so each test starts empty.

```ts
import { afterEach, beforeEach, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

let server: TestServer;
beforeEach(async () => { server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00Z") }); });
afterEach(async () => { await server.close(); });

it("pushes state to everyone in the room", async () => {
  const res = await server.request("/api/rooms", { method: "POST", body: { nickname: "שרה", browserId: "b1" } });
  expect(res.status).toBe(201);

  const a = await server.connectWs();
  a.send({ type: "room_join", code: "ABCD", browserId: "b1" });
  expect(await a.next("room_state")).toMatchObject({ ... });

  await server.clock.advance(45 * 60_000);   // fires due clock timers, awaits them
});
```

- `server.request(path, { method, body })` returns a fetch `Response`. `server.connectWs()` returns `{ send, next(type?, timeoutMs?), close }`.
- `server.db` is for inserting fixtures (e.g. approved puzzles). Assert through HTTP/WS responses, never by querying tables.
- Assert against literal expected values from the spec, not values recomputed the way the code computes them.
