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
src/app/globals.css        theme (Geniza): CSS variables (--color-*, --font-*, --space-*, --control-*, --motion), button/.primary/.button, .panel, .scene, .ltr, .visually-hidden, .error-text
src/client/                browser-side helpers (socket.ts: open /ws, reconnecting; use-room.ts: live room state; sound.ts: play("correct"); mute.ts: sound-off preference; chat-off.ts: chat-off preference; stored-flag.ts: localStorage boolean)
public/backgrounds/        hand-authored SVG illustrations (cave entrance + 5 zones, no human figures)
src/shared/protocol.ts     wire types shared by server and browser (WsMessage, WS_PATH)
src/shared/backgrounds.ts  ZONE_IDS, ZoneId, default zone/cave background URLs
src/shared/chat.ts         chat wire types and MAX_CHAT_MESSAGE_LENGTH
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
test/support/              global-setup.ts (embedded Postgres), test-server.ts (helpers), rooms.ts (open/join/enter a room)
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

## Real-time: rooms, players and server push

The browser joins over HTTP (`POST /api/rooms`, `.../join`), then opens `/ws` and sends `room_join { code, browserId }`. It sends that again on every reconnect (`src/client/use-room.ts` does it for you).

| Frame | Direction | Meaning |
| --- | --- | --- |
| `room_join { code, browserId }` | client → server | Enter the room (a browser that already joined over HTTP). Errors: `not_in_room`, `room_not_found`, `room_closed`, `bad_request`, `invalid_browser_id`. |
| `room_state { room, player }` | server → that connection | Full state (`RoomEntry`), on every join and rejoin. |
| `room_updated { room }` | server → the whole room | The `RoomView` changed: a player came online or went offline, and later progress. |
| `room_closed` | server → the whole room | The room closed after 24 hours without activity. Its connections are out of the room from then on (`requireRoomMember` throws `not_in_room`); `useRoom` shows the `room_closed` error. |

**24h close** (`modules/rooms/closing.ts`): a room with no activity for 24 hours or more (`rooms.last_activity_at`, by the injected clock) gets status `closed`, which frees its code. The server sleeps on Render's free plan, so the DB decides, not a timer: every lookup of a code (HTTP join, GET, `room_join`) closes a stale room first, a sweep runs at startup, and then the next sweep is scheduled for when the oldest active room falls due. Joining, getting or entering a closed room fails with `room_closed` (HTTP 410).

`PlayerView.online` is true while the player has an open connection in the room. A player who leaves or disconnects stays in `players`, with `online: false`, and the room carries on without them. Reconnecting with the same browser id brings back the same player id and nickname.

**Push from any module**: import from `modules/rooms` (never use `room:`/`player:` hub channels yourself):

```ts
import { publishToRoom, requireRoomMember, sendToPlayer, touchRoom } from "../rooms";

ws: {
  async chat_send(conn, msg) {
    const { roomId, playerId } = requireRoomMember(conn);   // throws not_in_room before room_join
    await touchRoom(db, clock, roomId);                       // every player action: keeps the room alive (24h close)
    publishToRoom(hub, roomId, { type: "chat_message", ... }); // everyone in this room only (all their tabs)
    sendToPlayer(hub, playerId, { type: "chat_rejected" });   // one player only (all their tabs)
  },
},
```

- `publishToRoom(hub, roomId, msg, { except? })`, `sendToPlayer(hub, playerId, msg)`, `roomMember(conn)` (or undefined), `requireRoomMember(conn)` → `{ roomId, playerId, code }`.
- **Rule: every handler of a player action calls `touchRoom(db, clock, roomId)`** (answer, wrong attempt, hint request, chat message, ...). It sets `rooms.last_activity_at`, the only thing that keeps a room from closing after 24 hours. Call it before the handler changes anything: it throws `room_closed` (sent as the WS error) when the room is closed or already idle for 24 hours, so activity never revives a closed room. A handler that forgets it lets an active room close mid-game. Server-initiated work (automatic hints, timers) is not player activity: do not touch the room there. Test it the way `rooms/closing.test.ts` does: act at 23h, then check the room is still open 23h later.
- **Module lifecycle**: a `ServerModule` may define `start()` (awaited before the server listens, e.g. catch-up work after sleep and scheduling `clock` timers) and `stop()` (awaited on close: cancel those timers and finish work in progress).
- **Game events for other modules**: `onRoomMoved(db, listener)` from `modules/rooms` fires after a committed solve and after the `room_start` that started the game (used by the automatic hint). `ServerModule.onRoomFinished(roomId)` runs when a room finishes (used by `journey` for the end screen); an error in one hook is logged and does not stop the others.
- **Full state on (re)connect for your module**: add `onRoomJoin(conn, member)` to your `ServerModule` and `conn.send(...)` your snapshot (e.g. chat history, opened hints). It runs right after `room_state`, on every join and rejoin.
- In the browser, `useRoom(code, onMessage)` gives `{ connection, send }`. `onMessage` sees every frame, so your screen can handle its own types.

Test it through the socket, with the helpers in `test/support/rooms.ts`:

```ts
import { enterRoom, joinOverHttp, openRoom } from "../../../../test/support/rooms";

const { code } = await openRoom(server, "שרה", "browser-sarah");    // POST /api/rooms
const sarah = (await enterRoom(server, code, "browser-sarah")).ws;   // room_join, awaits room_state
await joinOverHttp(server, code, "רבקה", "browser-rivka");
const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
await sarah.next("room_updated");                                   // Rivka came online
rivka.send({ type: "chat_send", text: "שלום" });
expect(await sarah.next("chat_message")).toMatchObject({ text: "שלום" });
```

To show that a message did *not* reach a room, make something happen there afterwards and check that it is the next frame (`expect(await other.next()).toMatchObject(...)`). That is faster than waiting for a timeout.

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

## Design

Every screen follows the Geniza design kit (`geniza-design-kit/geniza-design-kit/`: docs/DESIGN-SYSTEM.md, SCREEN-SPECS.md, UI-UX-SPEC.md, VISUAL-QA.md). Read the chapter for your screen first. Where the kit conflicts with the project (it assumes 3s polling and no WebSocket), `escape-room-spec.md` and this file win: never change a server contract for a design reason.

- **Look**: Cinematic Heritage, an ancient archive (limestone, brass, parchment, walnut, lantern light). Solid panels with thin frames (`.panel`), no glass or heavy decoration. **No human figures or portraits, no music.** No text baked into images. Backgrounds are the hand-authored SVGs in `public/backgrounds/` or new original SVG/CSS.
- **Tokens**: use the variables in `globals.css`; never write a colour anywhere else. Gold `--color-accent` is for the one primary action per screen, with `--color-on-accent` text. `--color-success` (emerald) and `--color-warning` (clay) are for backgrounds/borders only; for text use `--color-success-text` and `--color-error-text`. Text pairs must meet WCAG AA (4.5:1, large text and UI parts 3:1); the ratios are noted next to each colour.
- **Type**: Heebo (`--font-body`) and Frank Ruhl Libre for headings (`--font-display`), self-hosted by `next/font` in `layout.tsx`. Body 18px, labels 16px, nothing under 15px; titles via `--font-size-title` (64px opening), `--font-size-zone-title` (36px), `--font-size-h2` (28px, puzzle title); timer `--font-size-timer` (32px) with `tabular-nums`. No letter-spacing on Hebrew.
- **Controls**: `<button>` is the outlined secondary; `className="primary"` is gold. A link that acts as a button gets `className="button"`. Buttons and inputs are `--control-height` (52px); every target is at least `--control-min` (44px). States: hover, active, the global 2px focus ring (never remove it), `disabled`, loading (`disabled` + `aria-busy="true"` shows a spinner), and errors as words next to the field (`aria-invalid`, `aria-describedby`, focus the field). Never colour alone.
- **Motion**: `var(--motion)` (180ms) for components, up to `var(--motion-zone)` for zone transitions. `prefers-reduced-motion` zeroes both and stops animations; anything decorative must still make sense without motion.
- **RTL**: logical CSS only. Room codes, times and other Latin/number islands are LTR islands (`.ltr`, `dir="ltr"`, `<bdi>` for user text). Desktop only, 1024px minimum, no horizontal scroll at 1280×720, 1440×900, 1920×1080.
- **Game screen (S05)**: header 80px (zone name and room code with copy on the right, timer in the centre and always visible, sound and chat toggles on the left); journey map 72px (five zones right to left: Land of Israel, Babylon, Spain, Eastern Europe, Jerusalem; done ✓, current framed, future locked; "X מתוך 8"); puzzle in the centre; chat/team panel 300px on the inline end (left), collapsing when chat is off. The lobby (`room/[code]`) already uses this two-column grid.
- **Accessibility**: Tab order follows reading order, icons have accessible names, status messages use `role="status"`/`aria-live` (never announce the timer every second), keyboard alternatives for drag, hotspots and the safe.

## Testing

Tests go through the public seam only: HTTP `/api/*` and the `/ws` WebSocket. They run against a real Postgres with a fake clock. Do not unit-test internals or mock the database. Put tests next to the module: `src/server/modules/<module>/<topic>.test.ts`. Tests of shared server plumbing (router, WS dispatch) sit next to it (`src/server/http/`), still going through HTTP/WS. The only non-seam tests are `test/support/fake-clock.test.ts`, which tests the test infrastructure itself, and browser-side interaction tests of screens whose server side is already covered through the seam (e.g. `src/app/home-screen.test.tsx`: the opening buttons open their forms and the forms call the API). Those start with `// @vitest-environment jsdom`, use `@testing-library/react`, stub `fetch` and `next/navigation`, and sit next to the component as `*.test.tsx`.

- `npm test` starts an embedded Postgres (real binaries via `embedded-postgres`, data in `.pg-test-data/`), creates `escape_room_test`, runs all migrations, and stops it at the end. Set `DATABASE_URL_TEST` to use your own Postgres instead. It gets truncated.
- Run tests from a folder whose path is ASCII only. `embedded-postgres` initdb fails ("invalid byte sequence for encoding UTF8") when its binaries sit under a non-ASCII path such as this repo's Hebrew folder name. Put worktrees under e.g. `D:/wt/escape-room/<branch>`, and give parallel runs different `PG_TEST_PORT`s.
- Test files run one at a time (shared DB). `startTestServer()` truncates every table, so each test starts empty. To test a server restart, `await server.close()` and start another with `{ clock: server.clock, keepData: true }`.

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
