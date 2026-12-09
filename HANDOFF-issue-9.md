# Handoff: issue #9 (room chat)

Branch `issue-9-chat`, based on `020234d`. `main` has since moved (geniza-design-kit merge), so rebase before merging. Nothing is pushed.

## Acceptance criteria

| Criterion | Status |
| --- | --- |
| A message reaches every player in the room and nobody else | Done (tests: sender + other player get it, another room does not, a socket that hasn't joined gets `not_in_room`) |
| A late joiner sees earlier messages | Done (`chat_history` through `onRoomJoin` on join and on reconnect, oldest first) |
| Banned words are filtered | Done (Hebrew + English, whole words, also after Hebrew prefix letters; masked with `*`, the message is kept; list in `src/server/modules/chat/bad-words.ts`; only masked text is stored) |
| The chat-off button works | Done (client-only, saved in localStorage, `src/client/chat-off.ts`). No automated test, since the project has no browser tests |
| API tests | Done (20 tests in `src/server/modules/chat/chat.test.ts`, through the WebSocket with the fake clock) |
| Short, with a length limit | Done (trimmed, 1–200 code points, else `invalid_chat_message`; the client counts code points the same way) |
| Every message calls `touchRoom` | Done in code. Not testable through the seam until #14 lands |

WS types: `chat_send { text }` (client → server), `chat_message { id, playerId, nickname, text, sentAt }` (to the whole room), `chat_history { messages }` (to the joining connection, after `room_state`). Errors: `not_in_room`, `invalid_chat_message`, `room_closed`.

## What is left, in order

1. Rebase on `main`, then re-run lint, typecheck, test and build.
2. Once #14 (inactive-room closing) is merged: in the "refuses a message once the room has closed" test, close the room through the seam (`clock.advance`) instead of `UPDATE rooms` through `server.db`. Optionally add a test that a chat message keeps a room from closing (this proves `touchRoom` is called).
3. Optionally: add `src/shared/chat.ts`, `src/client/stored-flag.ts` and `src/client/chat-off.ts` to the CLAUDE.md "Layout" section.
4. Decide with the product owner whether closed rooms' messages should be deleted. Right now they stay in the DB, but a closed room can't be joined and refuses new messages.

## Status at handoff

- `npm run typecheck`: passes
- `npm run lint`: passes
- `PG_TEST_PORT=54309 npm test`: 11 files, 83 tests, all pass
- `npm run build`: succeeds
- No failing tests.

## Code review

Done (`code-review` against `main`: Standards + Spec). Fixed: the client used `maxLength`, which counts UTF-16 units, while the server counts code points; and "dick"/"crap" were removed from the list as false-positive-prone. Not changed (judgement calls): `invalid_chat_message` text says "200" literally (same pattern as `invalid_nickname`); `mute.ts` refactored onto `stored-flag.ts` (same exports, avoids duplicating the localStorage logic); the closed-room test uses a DB fixture update (see "left" #2).

## Gotchas

- The embedded test Postgres used to take the OS locale (WIN1255 on this machine), which cannot store emoji. `test/support/global-setup.ts` now passes `--encoding=UTF8 --locale=C`. Keep it.
- Every `room_join` now also sends `chat_history` right after `room_state`. A test that reads the next untyped frame (`ws.next()`) after joining will see it. `rooms/realtime.test.ts` "sends a room's updates only to that room" was changed to `next("room_updated")` for this reason. Other modules' tests may need the same.
- The room page change is 3 lines: an import, `const chat = useChat(); useRoom(code, chat.onMessage)`, and `<ChatPanel …/>`. If #4 also passes `onMessage` to `useRoom`, compose the two handlers when merging.
- No dev-server smoke test was done: there is no `.env`/`DATABASE_URL` in this worktree.
