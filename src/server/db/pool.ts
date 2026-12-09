import pg from "pg";

/** Connection pool for DATABASE_URL (Neon in production: keep `?sslmode=require` in the URL). */
export function createPool(connectionString: string): pg.Pool {
  const pool = new pg.Pool({ connectionString, max: 10 });
  pool.on("error", (err) => console.error("Postgres pool error", err));
  return pool;
}
