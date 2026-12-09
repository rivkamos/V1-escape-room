import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Clock } from "../../clock";
import type { Config } from "../../config";
import { AppError } from "../../errors";
import type { ApiRequest } from "../../module";
import type { AdminLoginResult } from "../../../shared/admin";

/** How long a login lasts. */
export const TOKEN_LIFETIME_MS = 12 * 60 * 60_000;

/**
 * Admin login without accounts or a session table: the token is `<expiry ms>.<HMAC of the expiry>`,
 * keyed by ADMIN_PASSWORD. Nothing is stored, a token cannot be forged without the password, and
 * changing the password logs every admin out.
 */
export function createAdminAuth(config: Config, clock: Clock) {
  function password(): string {
    if (config.adminPassword === undefined) throw new AppError(403, "admin_disabled");
    return config.adminPassword;
  }

  function sign(expiresMs: number): string {
    return createHmac("sha256", password()).update(`admin:${expiresMs}`).digest("base64url");
  }

  return {
    /** `POST /api/admin/login`: checks the password in constant time and issues a token. */
    login(body: unknown): AdminLoginResult {
      const expected = password();
      const given = (body as { password?: unknown } | undefined)?.password;
      if (typeof given !== "string") throw new AppError(400, "bad_request");
      if (!sameSecret(given, expected)) throw new AppError(401, "admin_wrong_password");
      const expiresMs = clock.now().getTime() + TOKEN_LIFETIME_MS;
      return { token: `${expiresMs}.${sign(expiresMs)}`, expiresAt: new Date(expiresMs).toISOString() };
    },

    /** Throws unless the request carries a valid, unexpired token. Returns when it expires. */
    require(req: ApiRequest): { expiresAt: string } {
      password();
      const match = /^Bearer ([0-9]{1,16})\.([A-Za-z0-9_-]{1,100})$/.exec(req.headers.authorization ?? "");
      if (!match) throw new AppError(401, "admin_unauthorized");
      const expiresMs = Number(match[1]);
      if (!sameSecret(match[2]!, sign(expiresMs)) || expiresMs <= clock.now().getTime()) {
        throw new AppError(401, "admin_unauthorized");
      }
      return { expiresAt: new Date(expiresMs).toISOString() };
    },
  };
}

export type AdminAuth = ReturnType<typeof createAdminAuth>;

/** Constant-time comparison: hashing first makes both sides the same length, so length leaks nothing either. */
function sameSecret(given: string, expected: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s, "utf8").digest();
  return timingSafeEqual(digest(given), digest(expected));
}
