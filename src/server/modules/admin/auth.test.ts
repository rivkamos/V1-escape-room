import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

const PASSWORD = "test-admin-password";

let server: TestServer;
afterEach(async () => {
  await server.close();
});

/** Every admin endpoint, with a body it would accept. */
function adminEndpoints(id: string): { method: string; path: string; body?: unknown }[] {
  const puzzle = {
    zone: 1,
    order: 1,
    type: "text",
    title: "חידה",
    prompt: "שאלה",
    content: {},
    acceptedAnswers: ["ירושלים"],
    hints: ["א", "ב", "ג"],
    estimatedSeconds: 300,
    explanation: "",
    sources: "",
    isExitPuzzle: false,
  };
  return [
    { method: "GET", path: "/api/admin/session" },
    { method: "GET", path: "/api/admin/puzzles" },
    { method: "GET", path: `/api/admin/puzzles/${id}` },
    { method: "POST", path: "/api/admin/puzzles", body: puzzle },
    { method: "PUT", path: `/api/admin/puzzles/${id}`, body: puzzle },
    { method: "POST", path: `/api/admin/puzzles/${id}/approve` },
    { method: "POST", path: `/api/admin/puzzles/${id}/reject` },
  ];
}

async function login(password: string): Promise<Response> {
  return server.request("/api/admin/login", { method: "POST", body: { password } });
}

describe("with an admin password", () => {
  beforeEach(async () => {
    server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
  });

  it("refuses every admin endpoint without a token, with a wrong token, or with a forged one", async () => {
    const id = await seedPuzzle(server, { acceptedAnswers: ["סוד-של-מנהלת"] });
    const forged = `${Date.parse("2026-03-02T10:00:00.000Z")}.${"A".repeat(43)}`;

    const attempts: Record<string, string>[] = [
      {},
      { authorization: "Bearer nonsense" },
      { authorization: `Bearer ${forged}` },
    ];
    for (const headers of attempts) {
      for (const { method, path, body } of adminEndpoints(id)) {
        const res = await server.request(path, { method, body, headers });
        expect({ method, path, status: res.status }).toEqual({ method, path, status: 401 });
        const text = await res.text();
        expect(JSON.parse(text)).toEqual({ error: { code: "admin_unauthorized" } });
        expect(text).not.toContain("סוד-של-מנהלת");
      }
    }
  });

  it("refuses a wrong password, and lets the right one in", async () => {
    const wrong = await login("not-the-password");
    expect(wrong.status).toBe(401);
    expect(await wrong.json()).toEqual({ error: { code: "admin_wrong_password" } });
    expect((await login("")).status).toBe(401);
    expect((await server.request("/api/admin/login", { method: "POST", body: {} })).status).toBe(400);

    const right = await login(PASSWORD);
    expect(right.status).toBe(200);
    const { token, expiresAt } = (await right.json()) as { token: string; expiresAt: string };
    expect(token).not.toContain(PASSWORD);
    expect(expiresAt).toBe("2026-03-01T22:00:00.000Z");

    const session = await server.request("/api/admin/session", { headers: { authorization: `Bearer ${token}` } });
    expect(session.status).toBe(200);
    expect(await session.json()).toEqual({ expiresAt: "2026-03-01T22:00:00.000Z" });
  });

  it("slows password guessing: after 10 wrong passwords in a minute, refuses every login until the minute ends", async () => {
    for (let i = 0; i < 10; i++) expect((await login(`guess-${i}`)).status).toBe(401);

    for (const password of ["guess-10", PASSWORD]) {
      const res = await login(password);
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({ error: { code: "admin_too_many_attempts" } });
    }

    await server.clock.advance(60_000);
    expect((await login(PASSWORD)).status).toBe(200);
  });

  it("lets a token in for 12 hours, then asks to log in again", async () => {
    const { token } = (await (await login(PASSWORD)).json()) as { token: string };
    const headers = { authorization: `Bearer ${token}` };

    await server.clock.advance(12 * 60 * 60_000 - 1000);
    expect((await server.request("/api/admin/puzzles", { headers })).status).toBe(200);

    await server.clock.advance(1000);
    const expired = await server.request("/api/admin/puzzles", { headers });
    expect(expired.status).toBe(401);
    expect(await expired.json()).toEqual({ error: { code: "admin_unauthorized" } });
  });

  it("does not accept a token after the password changes", async () => {
    const { token } = (await (await login(PASSWORD)).json()) as { token: string };
    await server.close();
    server = await startTestServer({
      clock: server.clock,
      keepData: true,
      config: { adminPassword: "a-new-password" },
    });

    const res = await server.request("/api/admin/puzzles", { headers: { authorization: `Bearer ${token}` } });
    expect(res.status).toBe(401);
  });
});

describe("without an admin password (development)", () => {
  beforeEach(async () => {
    server = await startTestServer({
      clock: new FakeClock("2026-03-01T10:00:00.000Z"),
      config: { adminPassword: undefined },
    });
  });

  it("disables the admin screen: no login, no endpoint", async () => {
    for (const password of ["", "undefined", "test-admin-password"]) {
      const res = await login(password);
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ error: { code: "admin_disabled" } });
    }
    const id = await seedPuzzle(server);
    for (const { method, path, body } of adminEndpoints(id)) {
      const res = await server.request(path, { method, body, headers: { authorization: "Bearer x" } });
      expect({ path, status: res.status }).toEqual({ path, status: 403 });
    }
  });
});
