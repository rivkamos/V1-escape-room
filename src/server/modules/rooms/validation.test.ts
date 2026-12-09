import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

let server: TestServer;
beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
});
afterEach(async () => {
  await server.close();
});

async function openRoom(): Promise<string> {
  const res = await server.request("/api/rooms", { method: "POST", body: { nickname: "שרה", browserId: "browser-sarah" } });
  return (await res.json()).room.code;
}

// Both entry points take the same { nickname, browserId } body.
const endpoints: [string, () => Promise<string>][] = [
  ["POST /api/rooms", async () => "/api/rooms"],
  ["POST /api/rooms/:code/join", async () => `/api/rooms/${await openRoom()}/join`],
];

describe.each(endpoints)("%s input", (_name, pathFor) => {
  it.each([
    ["missing", { browserId: "browser-x" }],
    ["empty", { nickname: "", browserId: "browser-x" }],
    ["only spaces", { nickname: "   ", browserId: "browser-x" }],
    ["longer than 20 characters", { nickname: "א".repeat(21), browserId: "browser-x" }],
    ["not a string", { nickname: 7, browserId: "browser-x" }],
  ])("rejects a nickname that is %s with invalid_nickname", async (_case, body) => {
    const res = await server.request(await pathFor(), { method: "POST", body });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "invalid_nickname" } });
  });

  it.each([
    ["missing", { nickname: "רבקה" }],
    ["empty", { nickname: "רבקה", browserId: "" }],
    ["longer than 64 characters", { nickname: "רבקה", browserId: "b".repeat(65) }],
    ["made of other characters", { nickname: "רבקה", browserId: "browser id!" }],
  ])("rejects a browser id that is %s with invalid_browser_id", async (_case, body) => {
    const res = await server.request(await pathFor(), { method: "POST", body });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "invalid_browser_id" } });
  });

  it("rejects a request without a JSON object body with bad_request", async () => {
    const res = await server.request(await pathFor(), { method: "POST", body: ["שרה"] });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: "bad_request" } });
  });

  it("stores the nickname trimmed, with inner spaces collapsed, and accepts exactly 20 characters", async () => {
    const res = await server.request(await pathFor(), {
      method: "POST",
      body: { nickname: "  רבקה   לוי ", browserId: "3f1c2a9e-7b4d-4c1a-9e8f-1a2b3c4d5e6f" },
    });
    const twenty = await server.request(await pathFor(), {
      method: "POST",
      body: { nickname: "ב".repeat(20), browserId: "browser_twenty" },
    });

    expect((await res.json()).player.nickname).toBe("רבקה לוי");
    expect((await twenty.json()).player.nickname).toBe("ב".repeat(20));
  });
});
