import type { ModuleFactory } from "../../module";

/**
 * Admin screen API: ADMIN_PASSWORD login, puzzle/hint/background editing, approve/reject drafts.
 * Placeholder from issue #1: fill in routes / ws handlers here. Keep this module's code inside this folder.
 */
export const adminModule: ModuleFactory = () => ({
  name: "admin",
  routes: [],
  ws: {},
});
