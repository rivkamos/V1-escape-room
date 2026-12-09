/**
 * The only source of time for server and domain code.
 *
 * Never call `Date.now()`, `new Date()` or the global `setTimeout` in server/domain code:
 * take a `Clock` (it is on `AppContext`) so tests can drive time with `FakeClock`.
 */
export interface Clock {
  now(): Date;
  /** Runs `fn` once after `ms` milliseconds of clock time. */
  setTimeout(fn: () => void | Promise<void>, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

export interface TimerHandle {
  readonly id: number;
}

export const systemClock: Clock = (() => {
  const timers = new Map<number, ReturnType<typeof globalThis.setTimeout>>();
  let nextId = 1;
  return {
    now: () => new Date(),
    setTimeout(fn, ms) {
      const id = nextId++;
      const t = globalThis.setTimeout(() => {
        timers.delete(id);
        void Promise.resolve()
          .then(fn)
          .catch((err) => console.error("timer callback failed", err));
      }, ms);
      timers.set(id, t);
      return { id };
    },
    clearTimeout(handle) {
      const t = timers.get(handle.id);
      if (t !== undefined) globalThis.clearTimeout(t);
      timers.delete(handle.id);
    },
  };
})();

interface FakeTimer {
  id: number;
  at: number;
  fn: () => void | Promise<void>;
}

/** Manually driven clock for tests. Time only moves when you call `advance` or `set`. */
export class FakeClock implements Clock {
  private current: number;
  private timers: FakeTimer[] = [];
  private nextId = 1;

  constructor(start: Date | string = "2026-01-01T09:00:00.000Z") {
    this.current = new Date(start).getTime();
  }

  now(): Date {
    return new Date(this.current);
  }

  setTimeout(fn: () => void | Promise<void>, ms: number): TimerHandle {
    const id = this.nextId++;
    this.timers.push({ id, at: this.current + Math.max(0, ms), fn });
    return { id };
  }

  clearTimeout(handle: TimerHandle): void {
    this.timers = this.timers.filter((t) => t.id !== handle.id);
  }

  /** Moves time forward, running (and awaiting) every timer that falls due, in order. */
  async advance(ms: number): Promise<void> {
    await this.set(new Date(this.current + ms));
  }

  async set(to: Date | string): Promise<void> {
    const target = new Date(to).getTime();
    if (target < this.current) throw new Error("FakeClock cannot move backwards");
    for (;;) {
      const due = this.timers
        .filter((t) => t.at <= target)
        .sort((a, b) => a.at - b.at || a.id - b.id)[0];
      if (!due) break;
      this.timers = this.timers.filter((t) => t.id !== due.id);
      this.current = due.at;
      await due.fn();
    }
    this.current = target;
  }
}
