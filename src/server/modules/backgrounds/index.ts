import { CAVE_BACKGROUND, DEFAULT_ZONE_BACKGROUNDS, ZONE_IDS, type BackgroundsResponse } from "../../../shared/backgrounds";
import type { ModuleFactory } from "../../module";

/** Room illustrations: which background each zone shows. Defaults only until admin choices exist (#18). */
export const backgroundsModule: ModuleFactory = () => ({
  name: "backgrounds",
  routes: [
    {
      method: "GET",
      path: "/api/backgrounds",
      handler() {
        const body: BackgroundsResponse = {
          cave: CAVE_BACKGROUND,
          zones: ZONE_IDS.map((id) => ({ id, url: DEFAULT_ZONE_BACKGROUNDS[id] })),
        };
        return { body };
      },
    },
  ],
});
