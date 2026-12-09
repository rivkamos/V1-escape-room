export interface Config {
  port: number;
  databaseUrl: string;
  /** From ADMIN_PASSWORD. Undefined in development disables the admin screen; required in production. */
  adminPassword: string | undefined;
  production: boolean;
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
  };
}
