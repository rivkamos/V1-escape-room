import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";
import { enterRoom, joinOverHttp, openRoom, settle } from "../../../../test/support/rooms";

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00Z") });
});
afterEach(async () => {
  await server.close();
});

/**
 * Sarah opens a room and Rivka joins it. Both are connected, have read their (empty) chat history,
 * and Sarah has seen Rivka come online, so the next frame either gets is whatever the test causes.
 */
async function roomWithTwoPlayers() {
  const { code, playerId: sarahId } = await openRoom(server, "שרה", "browser-sarah");
  const sarah = (await enterRoom(server, code, "browser-sarah")).ws;
  await sarah.next("chat_history");
  const rivkaId = await joinOverHttp(server, code, "רבקה", "browser-rivka");
  const rivka = (await enterRoom(server, code, "browser-rivka")).ws;
  await rivka.next("chat_history");
  await sarah.next("room_updated");
  // Read every join frame (chat_history, puzzle_current, ...).
  await settle(sarah);
  await settle(rivka);
  return { code, sarah, rivka, sarahId, rivkaId };
}

it("sends a message to every player in the room, the sender included", async () => {
  const { sarah, rivka, sarahId } = await roomWithTwoPlayers();

  sarah.send({ type: "chat_send", text: "מישהו מצא את המפתח?" });

  const expected = {
    type: "chat_message",
    playerId: sarahId,
    nickname: "שרה",
    text: "מישהו מצא את המפתח?",
    sentAt: "2026-03-01T10:00:00.000Z",
  };
  expect(await rivka.next("chat_message")).toMatchObject(expected);
  expect(await sarah.next("chat_message")).toMatchObject(expected);
});

it("does not send a message to players of another room", async () => {
  const { sarah, rivka } = await roomWithTwoPlayers();
  const other = await openRoom(server, "לאה", "browser-leah");
  const leah = (await enterRoom(server, other.code, "browser-leah")).ws;
  await settle(leah);

  sarah.send({ type: "chat_send", text: "סוד של החדר שלנו" });
  await rivka.next("chat_message");
  leah.send({ type: "chat_send", text: "שלום מהחדר השני" });

  expect(await leah.next()).toMatchObject({ type: "chat_message", nickname: "לאה", text: "שלום מהחדר השני" });
});

it("refuses a message from a connection that has not joined a room", async () => {
  const stranger = await server.connectWs();

  stranger.send({ type: "chat_send", text: "שלום" });

  expect(await stranger.next()).toEqual({ type: "error", code: "not_in_room", requestType: "chat_send" });
});

it("sends a late joiner every earlier message of the room, oldest first, when they join", async () => {
  const { code, sarah, rivka, sarahId, rivkaId } = await roomWithTwoPlayers();
  sarah.send({ type: "chat_send", text: "ראשונה" });
  await rivka.next("chat_message");
  await server.clock.advance(60_000);
  rivka.send({ type: "chat_send", text: "שנייה" });
  await sarah.next("chat_message");

  await joinOverHttp(server, code, "לאה", "browser-leah");
  const leah = await server.connectWs();
  leah.send({ type: "room_join", code, browserId: "browser-leah" });

  expect(await leah.next("room_state")).toMatchObject({ type: "room_state" });
  expect(await leah.next("chat_history")).toEqual({
    type: "chat_history",
    messages: [
      { id: expect.any(String), playerId: sarahId, nickname: "שרה", text: "ראשונה", sentAt: "2026-03-01T10:00:00.000Z" },
      { id: expect.any(String), playerId: rivkaId, nickname: "רבקה", text: "שנייה", sentAt: "2026-03-01T10:01:00.000Z" },
    ],
  });
});

it("sends an empty history to the first player of a new room", async () => {
  const { code } = await openRoom(server, "שרה", "browser-sarah");
  const sarah = await server.connectWs();
  sarah.send({ type: "room_join", code, browserId: "browser-sarah" });

  expect(await sarah.next("room_state")).toMatchObject({ type: "room_state" });
  expect(await sarah.next("chat_history")).toEqual({ type: "chat_history", messages: [] });
});

it("sends the history again when a player reconnects", async () => {
  const { code, sarah, rivka } = await roomWithTwoPlayers();
  sarah.send({ type: "chat_send", text: "נדבר אחרי החידה" });
  await sarah.next("chat_message");
  await rivka.close();

  const back = await server.connectWs();
  back.send({ type: "room_join", code, browserId: "browser-rivka" });

  expect(await back.next("room_state")).toMatchObject({ type: "room_state" });
  expect(await back.next("chat_history")).toMatchObject({
    type: "chat_history",
    messages: [{ nickname: "שרה", text: "נדבר אחרי החידה" }],
  });
});

it("trims a message before sending it", async () => {
  const { sarah, rivka } = await roomWithTwoPlayers();

  sarah.send({ type: "chat_send", text: "   יש לי רעיון  " });

  expect(await rivka.next("chat_message")).toMatchObject({ text: "יש לי רעיון" });
});

it("accepts a message of exactly 200 characters, counting an emoji as one character", async () => {
  const { sarah, rivka } = await roomWithTwoPlayers();
  const longest = "א".repeat(199) + "🔑";

  sarah.send({ type: "chat_send", text: longest });

  expect(await rivka.next("chat_message")).toMatchObject({ text: longest });
});

it.each([
  ["empty", ""],
  ["only spaces", "    "],
  ["longer than 200 characters", "א".repeat(201)],
  ["not a string", 42],
  ["missing", undefined],
])("refuses a message that is %s and sends it to nobody", async (_label, text) => {
  const { sarah, rivka } = await roomWithTwoPlayers();

  sarah.send({ type: "chat_send", text });

  expect(await sarah.next("error")).toEqual({ type: "error", code: "invalid_chat_message", requestType: "chat_send" });
  rivka.send({ type: "chat_send", text: "בדיקה" });
  expect(await sarah.next()).toMatchObject({ type: "chat_message", text: "בדיקה" });
});

describe("word filter", () => {
  it.each([
    ["an English word, in any letter case", "this puzzle is SHIT honestly", "this puzzle is **** honestly"],
    ["a Hebrew word", "איזה טמבל אני", "איזה **** אני"],
    ["a Hebrew word with a prefix letter, keeping the prefix", "והמטומטם הזה שכח", "וה****** הזה שכח"],
    ["every bad word in the message", "fuck, דביל!", "****, ****!"],
  ])("masks %s and keeps the rest of the message", async (_label, sent, shown) => {
    const { sarah, rivka } = await roomWithTwoPlayers();

    sarah.send({ type: "chat_send", text: sent });

    expect(await rivka.next("chat_message")).toMatchObject({ text: shown });
  });

  it("does not mask a bad word hidden inside an innocent word", async () => {
    const { sarah, rivka } = await roomWithTwoPlayers();

    sarah.send({ type: "chat_send", text: "the class assistant found Shittim on the map" });

    expect(await rivka.next("chat_message")).toMatchObject({ text: "the class assistant found Shittim on the map" });
  });

  it("keeps the masked text in the history, never the original words", async () => {
    const { code, sarah, rivka } = await roomWithTwoPlayers();
    sarah.send({ type: "chat_send", text: "איזה טמבל" });
    await rivka.next("chat_message");

    await joinOverHttp(server, code, "לאה", "browser-leah");
    const leah = await server.connectWs();
    leah.send({ type: "room_join", code, browserId: "browser-leah" });

    expect(await leah.next("chat_history")).toMatchObject({ messages: [{ text: "איזה ****" }] });
  });
});

const HOUR = 60 * 60_000;

it("refuses a message once the room has closed", async () => {
  const { sarah } = await roomWithTwoPlayers();
  await server.clock.advance(24 * HOUR);
  await sarah.next("room_closed");

  sarah.send({ type: "chat_send", text: "יש פה מישהו?" });

  // Her connection left the closed room, so nothing is published and she gets the refusal.
  expect(await sarah.next()).toEqual({ type: "error", code: "not_in_room", requestType: "chat_send" });
});

it("keeps the room open: a chat message counts as activity", async () => {
  const { code, sarah } = await roomWithTwoPlayers();
  await server.clock.advance(23 * HOUR);
  sarah.send({ type: "chat_send", text: "עוד כאן" });
  await sarah.next("chat_message");

  await server.clock.advance(23 * HOUR);

  const res = await server.request(`/api/rooms/${code}/join`, {
    method: "POST",
    body: { nickname: "לאה", browserId: "browser-leah" },
  });
  expect(res.status).toBe(200);
});
