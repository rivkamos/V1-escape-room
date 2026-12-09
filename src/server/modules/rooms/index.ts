import type { ModuleFactory } from "../../module";

/**
 * Rooms and game engine: create/join room, players, reconnect, progression, game clock, 24h closing.
 * Placeholder from issue #1: fill in routes / ws handlers here. Keep this module's code inside this folder.
 */
export const roomsModule: ModuleFactory = () => ({
  name: "rooms",
  routes: [],
  ws: {},
});
