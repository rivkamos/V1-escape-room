import type pg from "pg";

/**
 * "The room moved": an in-process signal for modules that schedule work by where a room is in the
 * game (the automatic hint, issue #8). Rooms emits it after a solve moved the room on (or finished
 * it) and after its game started; the work itself stays in the module that listens.
 *
 * Listeners are kept per server (by its database pool), so servers in one process (tests) never hear
 * each other. Emitting awaits every listener, so whatever a listener schedules is in place before the
 * room is told about the move. A listener's failure is logged and never fails the move.
 */
export type RoomMovedListener = (roomId: string) => Promise<void> | void;

const listeners = new WeakMap<pg.Pool, Set<RoomMovedListener>>();

/** Calls `listener` after each move of any room on this server. Returns a function that unsubscribes. */
export function onRoomMoved(db: pg.Pool, listener: RoomMovedListener): () => void {
  let set = listeners.get(db);
  if (!set) listeners.set(db, (set = new Set()));
  set.add(listener);
  return () => set.delete(listener);
}

/** Tells this server's listeners that the room moved. Rooms calls it; other modules listen. */
export async function roomMoved(db: pg.Pool, roomId: string): Promise<void> {
  await Promise.all(
    [...(listeners.get(db) ?? [])].map(async (listener) => {
      try {
        await listener(roomId);
      } catch (err) {
        console.error("room moved listener failed", err);
      }
    }),
  );
}
