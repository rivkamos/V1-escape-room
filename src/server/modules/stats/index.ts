import type { ModuleFactory } from "../../module";

/**
 * Statistics: recompute each puzzle's average time (~every 20 finished games) and hint rate.
 * Placeholder from issue #1: fill in routes / ws handlers here. Keep this module's code inside this folder.
 */
export const statsModule: ModuleFactory = () => ({
  name: "stats",
  routes: [],
  ws: {},
});
