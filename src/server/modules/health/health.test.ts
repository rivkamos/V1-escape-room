import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

describe("health", () => {
  let server: TestServer;

  beforeEach(async () => {
    server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
  });

  afterEach(async () => {
    await server.close();
  });

  it("reports ok, the clock time and the migrated schema version from the real database", async () => {
    const res = await server.request("/api/health");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "ok",
      time: "2026-03-01T10:00:00.000Z",
      schemaVersion: "0010_approve_content_drafts",
    });
  });
});
