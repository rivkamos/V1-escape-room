import { describe, expect, it } from "vitest";
import { FakeClock } from "../../src/server/clock";

// FakeClock is test infrastructure every later feature (timer, auto-hints, 24h room closing) relies on.
describe("FakeClock", () => {
  it("only moves when advanced, and fires due timers in order at their own time", async () => {
    const clock = new FakeClock("2026-01-01T00:00:00.000Z");
    const fired: string[] = [];
    clock.setTimeout(() => void fired.push(`b@${clock.now().toISOString()}`), 2000);
    clock.setTimeout(() => void fired.push(`a@${clock.now().toISOString()}`), 1000);
    const cancelled = clock.setTimeout(() => void fired.push("cancelled"), 1500);
    clock.clearTimeout(cancelled);

    await clock.advance(1500);
    expect(fired).toEqual(["a@2026-01-01T00:00:01.000Z"]);
    expect(clock.now().toISOString()).toBe("2026-01-01T00:00:01.500Z");

    await clock.advance(10_000);
    expect(fired).toEqual(["a@2026-01-01T00:00:01.000Z", "b@2026-01-01T00:00:02.000Z"]);
    expect(clock.now().toISOString()).toBe("2026-01-01T00:00:11.500Z");
  });

  it("awaits async timer callbacks and runs timers they schedule if those are due", async () => {
    const clock = new FakeClock("2026-01-01T00:00:00.000Z");
    const fired: number[] = [];
    clock.setTimeout(async () => {
      await new Promise((r) => setImmediate(r));
      fired.push(1);
      clock.setTimeout(() => void fired.push(2), 1000);
    }, 1000);

    await clock.advance(2000);

    expect(fired).toEqual([1, 2]);
  });
});
