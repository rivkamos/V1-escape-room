import { rm } from "node:fs/promises";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";
import type { TestProject } from "vitest/node";
import { runMigrations } from "../../src/server/db/migrate";
import { loadDotEnv } from "../../src/server/env";

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

const TEST_DB_NAME = "escape_room_test";

/**
 * Starts a real Postgres for the test run and migrates it.
 *
 * - If DATABASE_URL_TEST is set (environment or .env), that database is used as-is (it must already exist).
 * - Otherwise real Postgres binaries are started via `embedded-postgres`, with the data
 *   directory in `.pg-test-data/` (port PG_TEST_PORT, default 54329).
 */
export default async function setup(project: TestProject) {
  loadDotEnv();
  let embedded: EmbeddedPostgres | undefined;
  let databaseUrl = process.env.DATABASE_URL_TEST;

  if (databaseUrl && databaseUrl === process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL_TEST must not equal DATABASE_URL: tests truncate every table.");
  }

  if (!databaseUrl) {
    const port = Number(process.env.PG_TEST_PORT ?? 54329);
    const databaseDir = path.resolve(".pg-test-data");
    // Leftover from a crashed run: start from a fresh cluster.
    await rm(databaseDir, { recursive: true, force: true });
    embedded = new EmbeddedPostgres({
      databaseDir,
      user: "postgres",
      password: "postgres",
      port,
      persistent: false,
      // UTF8 like production. Without it initdb takes the OS locale (e.g. WIN1255), which cannot store emoji.
      initdbFlags: ["--encoding=UTF8", "--locale=C"],
      onLog: () => {},
      onError: () => {},
    });
    await embedded.initialise();
    await embedded.start();
    await embedded.createDatabase(TEST_DB_NAME);
    databaseUrl = `postgres://postgres:postgres@localhost:${port}/${TEST_DB_NAME}`;
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  try {
    await runMigrations(pool);
  } finally {
    await pool.end();
  }

  project.provide("databaseUrl", databaseUrl);

  return async () => {
    await embedded?.stop();
  };
}
