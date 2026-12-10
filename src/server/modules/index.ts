import type { ModuleFactory } from "../module";
import { adminModule } from "./admin";
import { backgroundsModule } from "./backgrounds";
import { chatModule } from "./chat";
import { healthModule } from "./health";
import { hintsModule } from "./hints";
import { journeyModule } from "./journey";
import { puzzlesModule } from "./puzzles";
import { roomsModule } from "./rooms";
import { statsModule } from "./stats";

/**
 * Every server module. Each module owns its folder; add a new line here only when adding a new module.
 * Route paths and WebSocket message types must be unique across modules (checked at startup).
 */
export const allModules: ModuleFactory[] = [
  healthModule,
  roomsModule,
  puzzlesModule,
  hintsModule,
  chatModule,
  adminModule,
  statsModule,
  backgroundsModule,
  journeyModule,
];
