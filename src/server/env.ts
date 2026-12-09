import { existsSync } from "node:fs";

/** Loads `.env` into process.env for local runs (Render injects env vars directly). */
export function loadDotEnv(file = ".env"): void {
  if (existsSync(file)) process.loadEnvFile(file);
}
