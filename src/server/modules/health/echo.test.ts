import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

describe("WebSocket echo", () => {
  let server: TestServer;

  beforeEach(async () => {
    server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
  });

  afterEach(async () => {
    await server.close();
  });

  it("echoes the payload back with the server clock time", async () => {
    const ws = await server.connectWs();

    ws.send({ type: "echo", payload: { text: "שלום" } });
    expect(await ws.next("echo")).toEqual({
      type: "echo",
      payload: { text: "שלום" },
      serverTime: "2026-03-01T10:00:00.000Z",
    });

    await server.clock.advance(90_000);
    ws.send({ type: "echo", payload: 2 });
    expect(await ws.next("echo")).toMatchObject({ payload: 2, serverTime: "2026-03-01T10:01:30.000Z" });
  });

  it("answers an unknown message type with an error code", async () => {
    const ws = await server.connectWs();

    ws.send({ type: "no_such_type" });

    expect(await ws.next("error")).toEqual({
      type: "error",
      code: "unknown_message_type",
      requestType: "no_such_type",
    });
  });

  it("answers a frame that is not a JSON message with an error code", async () => {
    const ws = await server.connectWs();

    ws.send("not an object");

    expect(await ws.next("error")).toEqual({ type: "error", code: "invalid_message" });
  });
});
