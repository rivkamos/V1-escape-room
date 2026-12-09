/**
 * Applies pending SQL migrations from `migrations/`.
 *   npm run migrate            → DATABASE_URL (Neon in production)
 *   npm run migrate -- --test  → DATABASE_URL_TEST (tests normally migrate their own DB automatically)
 */
import { createPool } from "../src/server/db/pool";
import { runMigrations } from "../src/server/db/migrate";
import { loadDotEnv } from "../src/server/env";

loadDotEnv();
const useTest = process.argv.includes("--test");
const varName = useTest ? "DATABASE_URL_TEST" : "DATABASE_URL";
const url = process.env[varName];
if (!url) {
  console.error(`${varName} is not set (see .env.example)`);
  process.exit(1);
}

const pool = createPool(url);
try {
  const applied = await runMigrations(pool);
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date.");
} finally {
  await pool.end();
}
