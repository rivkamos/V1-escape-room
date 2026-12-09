import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeClock } from "../../clock";
import { seedPuzzle } from "../../../../test/support/puzzles";
import { enterRoom, openRoom, settle } from "../../../../test/support/rooms";
import { startTestServer, type TestServer } from "../../../../test/support/test-server";

/** Repo `public/` folder, which Next.js serves at `/`. */
const PUBLIC_DIR = path.resolve(import.meta.dirname, "../../../../public");

/** The default game backgrounds (no admin choices). */
const DEFAULTS = {
  cave: "/backgrounds/cave-entrance.svg",
  zones: [
    { id: "land_of_israel", url: "/backgrounds/land-of-israel.svg" },
    { id: "babylon", url: "/backgrounds/babylon.svg" },
    { id: "spain", url: "/backgrounds/spain.svg" },
    { id: "eastern_europe", url: "/backgrounds/eastern-europe.svg" },
    { id: "jerusalem", url: "/backgrounds/jerusalem.svg" },
  ],
  puzzles: {},
};

/** Small files of each type (only their headers matter to the server). */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x1a, 0, 0, 0]), Buffer.from("WEBPVP8 "), Buffer.alloc(14)]);
const AVIF = Buffer.concat([Buffer.from([0, 0, 0, 0x1c]), Buffer.from("ftypavif"), Buffer.alloc(4), Buffer.from("avifmif1miaf")]);
const SVG = Buffer.from(
  '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9" fill="#101619"/></svg>',
);

/** An uploaded image's URL: `/api/backgrounds/files/<uuid>.<ext>`, whatever the file was called. */
const UPLOAD_URL = (ext: string) =>
  new RegExp(`^/api/backgrounds/files/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.${ext}$`);

interface Image {
  id: string;
  url: string;
  builtin: boolean;
}

let server: TestServer;
let token: string;

beforeEach(async () => {
  server = await startTestServer({ clock: new FakeClock("2026-03-01T10:00:00.000Z") });
  const res = await server.request("/api/admin/login", { method: "POST", body: { password: "test-admin-password" } });
  token = ((await res.json()) as { token: string }).token;
});

afterEach(async () => {
  await server.close();
});

/** A JSON request as the logged-in admin. */
function admin(urlPath: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
  return server.request(urlPath, { ...init, headers: { authorization: `Bearer ${token}` } });
}

/** Uploads raw bytes as the admin, the way the browser sends a picked file. */
function uploadRaw(data: Buffer, contentType: string, auth = `Bearer ${token}`): Promise<Response> {
  return fetch(`${server.baseUrl}/api/admin/backgrounds/images`, {
    method: "POST",
    headers: { "content-type": contentType, authorization: auth },
    body: new Uint8Array(data),
  });
}

async function upload(data: Buffer, contentType: string): Promise<Image> {
  const res = await uploadRaw(data, contentType);
  expect(res.status).toBe(201);
  return ((await res.json()) as { image: Image }).image;
}

async function game(): Promise<Record<string, unknown>> {
  const res = await server.request("/api/backgrounds");
  expect(res.status).toBe(200);
  return (await res.json()) as Record<string, unknown>;
}

async function errorCode(res: Response): Promise<string> {
  return ((await res.json()) as { error: { code: string } }).error.code;
}

describe("default backgrounds", () => {
  it("lists the cave entrance and the 5 zones in route order, each with its default illustration", async () => {
    expect(await game()).toEqual(DEFAULTS);
  });

  it("points every listed URL at a self-contained SVG in public/ (no external images, links or scripts)", async () => {
    const body = (await game()) as { cave: string; zones: { url: string }[] };
    const urls = [body.cave, ...body.zones.map((z) => z.url)];

    for (const url of urls) {
      const svg = await readFile(path.join(PUBLIC_DIR, url), "utf8");
      expect(svg, url).toMatch(/^<svg [^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      expect(svg, url).toMatch(/<\/svg>\s*$/);
      expect(svg, url).not.toMatch(/<image|<script|<foreignObject|href="(?!#)|url\((?!#)/i);
    }
  });
});

describe("admin background routes", () => {
  it("need the admin login", async () => {
    const attempts = [
      server.request("/api/admin/backgrounds"),
      server.request("/api/admin/backgrounds/zones/1", { method: "PUT", body: { image: "spain" } }),
      server.request("/api/admin/backgrounds/images/00000000-0000-4000-8000-000000000000", { method: "DELETE" }),
      uploadRaw(PNG, "image/png", "Bearer 1.forged"),
    ];
    for (const res of await Promise.all(attempts)) {
      expect(res.status).toBe(401);
      expect(await errorCode(res)).toBe("admin_unauthorized");
    }
    expect(await game()).toEqual(DEFAULTS);
  });

  it("offers the 6 built-in illustrations, each zone on its default", async () => {
    const res = await admin("/api/admin/backgrounds");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      images: [
        { id: "cave_entrance", url: "/backgrounds/cave-entrance.svg", builtin: true },
        { id: "land_of_israel", url: "/backgrounds/land-of-israel.svg", builtin: true },
        { id: "babylon", url: "/backgrounds/babylon.svg", builtin: true },
        { id: "spain", url: "/backgrounds/spain.svg", builtin: true },
        { id: "eastern_europe", url: "/backgrounds/eastern-europe.svg", builtin: true },
        { id: "jerusalem", url: "/backgrounds/jerusalem.svg", builtin: true },
      ],
      zones: [
        { id: "land_of_israel", image: null, url: "/backgrounds/land-of-israel.svg" },
        { id: "babylon", image: null, url: "/backgrounds/babylon.svg" },
        { id: "spain", image: null, url: "/backgrounds/spain.svg" },
        { id: "eastern_europe", image: null, url: "/backgrounds/eastern-europe.svg" },
        { id: "jerusalem", image: null, url: "/backgrounds/jerusalem.svg" },
      ],
      puzzles: [],
    });
  });
});

describe("uploading", () => {
  it("stores the image and serves it at an id URL, with headers that keep it inert", async () => {
    const image = await upload(PNG, "image/png");
    expect(image).toMatchObject({
      builtin: false,
      contentType: "image/png",
      size: PNG.length,
      createdAt: "2026-03-01T10:00:00.000Z",
    });
    expect(image.url).toMatch(UPLOAD_URL("png"));

    const res = await fetch(server.baseUrl + image.url);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/png");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; style-src 'unsafe-inline'; sandbox");
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true);

    const library = (await (await admin("/api/admin/backgrounds")).json()) as { images: Image[] };
    expect(library.images.at(-1)).toEqual(image);
  });

  it("accepts webp, avif, jpeg and a plain svg, each under its own extension", async () => {
    expect((await upload(WEBP, "image/webp")).url).toMatch(UPLOAD_URL("webp"));
    expect((await upload(AVIF, "image/avif")).url).toMatch(UPLOAD_URL("avif"));
    expect((await upload(JPEG, "image/jpeg")).url).toMatch(UPLOAD_URL("jpg"));
    const svg = await upload(SVG, "image/svg+xml");
    expect(svg.url).toMatch(UPLOAD_URL("svg"));

    const res = await fetch(server.baseUrl + svg.url);
    expect(res.headers.get("content-type")).toBe("image/svg+xml");
    expect(res.headers.get("content-security-policy")).toBe("default-src 'none'; style-src 'unsafe-inline'; sandbox");
    expect(await res.text()).toBe(SVG.toString());
  });

  it("refuses other types, and bytes that are not the declared type", async () => {
    const refused = [
      uploadRaw(Buffer.from("GIF89a\x01\x00\x01\x00"), "image/gif"),
      uploadRaw(Buffer.from("<html><body>hi</body></html>"), "text/html"),
      uploadRaw(JPEG, "image/png"),
      uploadRaw(Buffer.from("<html><svg></svg></html>"), "image/svg+xml"),
      // A DTD with its own entities is not a plain drawing.
      uploadRaw(Buffer.from('<!DOCTYPE svg [<!ENTITY x "y">]><svg xmlns="http://www.w3.org/2000/svg"></svg>'), "image/svg+xml"),
      uploadRaw(Buffer.alloc(0), "image/png"),
    ];
    for (const res of await Promise.all(refused)) {
      expect(res.status).toBe(415);
      expect(await errorCode(res)).toBe("background_file_type");
    }
    const library = (await (await admin("/api/admin/backgrounds")).json()) as { images: Image[] };
    expect(library.images.filter((i) => !i.builtin)).toEqual([]);
  });

  it("refuses an SVG with a script, an event handler or a javascript: link", async () => {
    for (const svg of [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect/></a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="&#106;avascript:alert(1)"><rect/></a></svg>',
      '<svg xmlns="http://www.w3.org/2000/svg"><a href="&#x6A;avascript:alert(1)"><rect/></a></svg>',
    ]) {
      const res = await uploadRaw(Buffer.from(svg), "image/svg+xml");
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("background_file_unsafe");
    }
  });

  it("accepts an SVG with the external DOCTYPE that drawing programs write", async () => {
    const svg =
      '<?xml version="1.0" encoding="utf-8"?>\n<!-- Generator: Adobe Illustrator 27.0 -->\n' +
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n' +
      '<svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9"><rect width="16" height="9"/></svg>';
    expect((await upload(Buffer.from(svg), "image/svg+xml")).url).toMatch(UPLOAD_URL("svg"));
  });

  it("allows up to 2 MB", async () => {
    const limit = 2 * 1024 * 1024;
    const big = Buffer.concat([PNG, Buffer.alloc(limit - PNG.length)]);
    expect((await upload(big, "image/png")).url).toMatch(UPLOAD_URL("png"));

    const res = await uploadRaw(Buffer.concat([big, Buffer.alloc(1)]), "image/png");
    expect(res.status).toBe(413);
    expect(await errorCode(res)).toBe("body_too_large");
  });

  it("serves nothing for unknown ids or another extension", async () => {
    const { id } = await upload(PNG, "image/png");
    for (const url of [
      `/api/backgrounds/files/${id}.jpg`,
      `/api/backgrounds/files/${id}`,
      `/api/backgrounds/files/${id.toUpperCase()}.png`,
      "/api/backgrounds/files/00000000-0000-4000-8000-000000000000.png",
      "/api/backgrounds/files/not-an-id.png",
    ]) {
      const res = await fetch(server.baseUrl + url);
      expect(res.status, url).toBe(404);
      expect(await errorCode(res)).toBe("background_not_found");
    }
  });

  it("keeps uploads and choices across a server restart (they live in the database, not on disk)", async () => {
    const image = await upload(PNG, "image/png");
    await admin("/api/admin/backgrounds/zones/3", { method: "PUT", body: { image: image.id } });

    await server.close();
    server = await startTestServer({ clock: server.clock, keepData: true });

    const res = await fetch(server.baseUrl + image.url);
    expect(Buffer.from(await res.arrayBuffer()).equals(PNG)).toBe(true);
    expect(((await game()) as typeof DEFAULTS).zones[2]).toEqual({ id: "spain", url: image.url });
  });
});

describe("choosing", () => {
  it("sets a zone to an upload or another built-in, and back to its default", async () => {
    const image = await upload(WEBP, "image/webp");

    const first = await admin("/api/admin/backgrounds/zones/2", { method: "PUT", body: { image: image.id } });
    expect(first.status).toBe(200);
    expect(((await first.json()) as { zones: unknown[] }).zones[1]).toEqual({
      id: "babylon",
      image: image.id,
      url: image.url,
    });
    await admin("/api/admin/backgrounds/zones/5", { method: "PUT", body: { image: "cave_entrance" } });

    expect(await game()).toEqual({
      ...DEFAULTS,
      zones: [
        { id: "land_of_israel", url: "/backgrounds/land-of-israel.svg" },
        { id: "babylon", url: image.url },
        { id: "spain", url: "/backgrounds/spain.svg" },
        { id: "eastern_europe", url: "/backgrounds/eastern-europe.svg" },
        { id: "jerusalem", url: "/backgrounds/cave-entrance.svg" },
      ],
    });

    await admin("/api/admin/backgrounds/zones/2", { method: "PUT", body: { image: null } });
    await admin("/api/admin/backgrounds/zones/5", { method: "PUT", body: { image: null } });
    expect(await game()).toEqual(DEFAULTS);
  });

  it("gives a puzzle its own background, over its zone's", async () => {
    const puzzleId = await seedPuzzle(server, { zone: 3 });
    const image = await upload(PNG, "image/png");

    const res = await admin(`/api/admin/backgrounds/puzzles/${puzzleId}`, { method: "PUT", body: { image: image.id } });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { puzzles: unknown }).puzzles).toEqual([{ puzzleId, image: image.id, url: image.url }]);
    expect(await game()).toEqual({ ...DEFAULTS, puzzles: { [puzzleId]: image.url } });

    await admin(`/api/admin/backgrounds/puzzles/${puzzleId}`, { method: "PUT", body: { image: "jerusalem" } });
    expect(await game()).toEqual({ ...DEFAULTS, puzzles: { [puzzleId]: "/backgrounds/jerusalem.svg" } });

    await admin(`/api/admin/backgrounds/puzzles/${puzzleId}`, { method: "PUT", body: { image: null } });
    expect(await game()).toEqual(DEFAULTS);
  });

  it("refuses unknown images, zones and puzzles", async () => {
    const puzzleId = await seedPuzzle(server);
    const cases: [string, unknown, number, string][] = [
      ["/api/admin/backgrounds/zones/1", { image: "00000000-0000-4000-8000-000000000000" }, 404, "background_not_found"],
      ["/api/admin/backgrounds/zones/1", { image: "/backgrounds/spain.svg" }, 404, "background_not_found"],
      ["/api/admin/backgrounds/zones/1", { image: 7 }, 400, "bad_request"],
      ["/api/admin/backgrounds/zones/1", {}, 400, "bad_request"],
      ["/api/admin/backgrounds/zones/0", { image: "spain" }, 404, "not_found"],
      ["/api/admin/backgrounds/zones/6", { image: "spain" }, 404, "not_found"],
      [`/api/admin/backgrounds/puzzles/${puzzleId}`, { image: "nope" }, 404, "background_not_found"],
      ["/api/admin/backgrounds/puzzles/00000000-0000-4000-8000-000000000000", { image: "spain" }, 404, "puzzle_not_found"],
      ["/api/admin/backgrounds/puzzles/x", { image: "spain" }, 404, "puzzle_not_found"],
    ];
    for (const [url, body, status, code] of cases) {
      const res = await admin(url, { method: "PUT", body });
      expect(res.status, `${url} ${JSON.stringify(body)}`).toBe(status);
      expect(await errorCode(res)).toBe(code);
    }
    expect(await game()).toEqual(DEFAULTS);
  });

  it("deleting an upload puts what showed it back on its default", async () => {
    const puzzleId = await seedPuzzle(server);
    const image = await upload(PNG, "image/png");
    await admin("/api/admin/backgrounds/zones/1", { method: "PUT", body: { image: image.id } });
    await admin(`/api/admin/backgrounds/puzzles/${puzzleId}`, { method: "PUT", body: { image: image.id } });

    const res = await admin(`/api/admin/backgrounds/images/${image.id}`, { method: "DELETE" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { images: Image[] }).images.map((i) => i.id)).not.toContain(image.id);
    expect(await game()).toEqual(DEFAULTS);
    expect((await fetch(server.baseUrl + image.url)).status).toBe(404);

    const again = await admin(`/api/admin/backgrounds/images/${image.id}`, { method: "DELETE" });
    expect(again.status).toBe(404);
    expect(await errorCode(again)).toBe("background_not_found");
  });

  it("lets an image_click puzzle use an uploaded picture, which cannot be deleted while in use", async () => {
    const image = await upload(AVIF, "image/avif");
    const puzzleId = await seedPuzzle(server, {
      type: "image_click",
      content: { image: image.url, regions: [{ id: "lamp", label: "מנורה", x: 10, y: 10, width: 10, height: 10 }] },
      acceptedAnswers: ["lamp"],
    });
    const { code } = await openRoom(server, "שרה", "browser-sarah");
    const { ws } = await enterRoom(server, code, "browser-sarah");
    expect(await ws.next("puzzle_current")).toMatchObject({ puzzle: { type: "image_click", image: image.url } });

    const refused = await admin(`/api/admin/backgrounds/images/${image.id}`, { method: "DELETE" });
    expect(refused.status).toBe(409);
    expect(await errorCode(refused)).toBe("background_in_use");
    expect((await fetch(server.baseUrl + image.url)).status).toBe(200);

    // Once the puzzle shows another picture, the image can go.
    await server.db.query("UPDATE puzzles SET content = content - 'image' WHERE id = $1", [puzzleId]);
    expect((await admin(`/api/admin/backgrounds/images/${image.id}`, { method: "DELETE" })).status).toBe(200);
  });
});

describe("in the room", () => {
  it("sends the backgrounds on every join, and pushes each change to every room", async () => {
    const puzzleId = await seedPuzzle(server);
    const room1 = await openRoom(server, "שרה", "browser-sarah");
    const room2 = await openRoom(server, "רבקה", "browser-rivka");
    const sarah = (await enterRoom(server, room1.code, "browser-sarah")).ws;
    const rivka = (await enterRoom(server, room2.code, "browser-rivka")).ws;
    expect(await sarah.next("backgrounds_state")).toEqual({ type: "backgrounds_state", backgrounds: DEFAULTS });
    await settle(sarah);
    await settle(rivka);

    const image = await upload(PNG, "image/png");
    await admin("/api/admin/backgrounds/zones/1", { method: "PUT", body: { image: image.id } });
    const zones = DEFAULTS.zones.map((z) => (z.id === "land_of_israel" ? { ...z, url: image.url } : z));
    // Uploading alone changes nothing in the game: the zone choice is the next frame.
    for (const ws of [sarah, rivka]) {
      expect(await ws.next()).toEqual({ type: "backgrounds_state", backgrounds: { ...DEFAULTS, zones } });
    }

    await admin(`/api/admin/backgrounds/puzzles/${puzzleId}`, { method: "PUT", body: { image: "babylon" } });
    const latest = { ...DEFAULTS, zones, puzzles: { [puzzleId]: "/backgrounds/babylon.svg" } };
    expect(await rivka.next()).toEqual({ type: "backgrounds_state", backgrounds: latest });

    // A rejoin gets the latest state.
    const again = (await enterRoom(server, room1.code, "browser-sarah")).ws;
    expect(await again.next("backgrounds_state")).toEqual({ type: "backgrounds_state", backgrounds: latest });
  });
});
