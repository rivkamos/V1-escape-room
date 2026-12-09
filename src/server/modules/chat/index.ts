import type { ModuleFactory } from "../../module";

/**
 * Chat: room-only messages over WebSocket, basic word filter, history until the room closes.
 * Placeholder from issue #1: fill in routes / ws handlers here. Keep this module's code inside this folder.
 */
export const chatModule: ModuleFactory = () => ({
  name: "chat",
  routes: [],
  ws: {},
});
