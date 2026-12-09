"use client";

/**
 * An on/off player preference saved in localStorage and shared by every tab of the site
 * (e.g. "sounds off" in mute.ts, "chat off" in chat-off.ts). Defaults to false.
 * Read it in React with `useSyncExternalStore(flag.subscribe, flag.get, () => false)`.
 */
export interface StoredFlag {
  get(): boolean;
  set(value: boolean): void;
  toggle(): void;
  /** Calls `listener` whenever the value changes (here or in another tab). Returns an unsubscribe. */
  subscribe(listener: () => void): () => void;
}

export function storedFlag(key: string): StoredFlag {
  const listeners = new Set<() => void>();
  let cache: boolean | undefined;

  function read(): boolean {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  }

  function onStorage(event: StorageEvent): void {
    if (event.key !== key) return;
    cache = read();
    listeners.forEach((listener) => listener());
  }

  const flag: StoredFlag = {
    get() {
      if (cache === undefined) cache = read();
      return cache;
    },
    set(value) {
      cache = value;
      try {
        window.localStorage.setItem(key, value ? "1" : "0");
      } catch {
        // Storage may be blocked (private mode); the choice still holds for this page.
      }
      listeners.forEach((listener) => listener());
    },
    toggle() {
      flag.set(!flag.get());
    },
    subscribe(listener) {
      listeners.add(listener);
      if (listeners.size === 1) window.addEventListener("storage", onStorage);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) window.removeEventListener("storage", onStorage);
      };
    },
  };
  return flag;
}
