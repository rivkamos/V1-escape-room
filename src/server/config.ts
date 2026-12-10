export interface Config {
  port: number;
  databaseUrl: string;
  /** From ADMIN_PASSWORD. Undefined in development disables the admin screen; required in production. */
  adminPassword: string | undefined;
  production: boolean;
  /**
   * From SEED_CONTENT (default on; "false" or "0" turns it off). On startup, load the content puzzles of
   * content/drafts.json that are not in the database yet, approved (owner's decision). Off in tests.
   */
  seedContent: boolean;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env.NODE_ENV === "production";
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is not set (see .env.example)");
  const adminPassword = env.ADMIN_PASSWORD || undefined;
  if (production && !adminPassword) throw new Error("ADMIN_PASSWORD must be set in production");
  return {
    port: Number(env.PORT ?? 3000),
    databaseUrl,
    adminPassword,
    production,
    seedContent: !/^(false|0)$/i.test(env.SEED_CONTENT ?? ""),
  };
}
