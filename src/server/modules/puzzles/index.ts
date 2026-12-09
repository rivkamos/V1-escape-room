import type { ModuleFactory } from "../../module";

/**
 * Puzzle content: loads approved puzzles, client-safe puzzle views (never accepted answers), answer checking with normalisation.
 * Placeholder from issue #1: fill in routes / ws handlers here. Keep this module's code inside this folder.
 */
export const puzzlesModule: ModuleFactory = () => ({
  name: "puzzles",
  routes: [],
  ws: {},
});
