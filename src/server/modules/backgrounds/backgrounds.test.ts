import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

/** Repo `public/` folder, which Next.js serves at `/`. */
const PUBLIC_DIR = path.resolve(import.meta.dirname, "../../../../public");

describe("backgrounds", () => {
  let server: TestServer;

  beforeEach(async () => {
    server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
  });

  afterEach(async () => {
    await server.close();
  });

  it("lists the cave entrance and the 5 zones in route order, each with its default illustration", async () => {
    const res = await server.request("/api/backgrounds");

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      cave: "/backgrounds/cave-entrance.svg",
      zones: [
        { id: "land_of_israel", url: "/backgrounds/land-of-israel.svg" },
        { id: "babylon", url: "/backgrounds/babylon.svg" },
        { id: "spain", url: "/backgrounds/spain.svg" },
        { id: "eastern_europe", url: "/backgrounds/eastern-europe.svg" },
        { id: "jerusalem", url: "/backgrounds/jerusalem.svg" },
      ],
    });
  });

  it("points every listed URL at a self-contained SVG in public/ (no external images, links or scripts)", async () => {
    const body = (await (await server.request("/api/backgrounds")).json()) as { cave: string; zones: { url: string }[] };
    const urls = [body.cave, ...body.zones.map((z) => z.url)];

    for (const url of urls) {
      const svg = await readFile(path.join(PUBLIC_DIR, url), "utf8");
      expect(svg, url).toMatch(/^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      expect(svg, url).toMatch(/<\/svg>\s*$/);
      expect(svg, url).not.toMatch(/<image|<script|<foreignObject|href="(?!#)|url\((?!#)/i);
    }
  });
});
