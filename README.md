# חדר בריחה: מערת הגניזה

Online Hebrew escape room (Jewish history and geography). Desktop only, RTL.
Product spec: [escape-room-spec.md](escape-room-spec.md). Developer guide: [CLAUDE.md](CLAUDE.md).

## Local development

Requirements: Node 22+. No local Postgres or Docker is needed for tests.

```bash
npm install
cp .env.example .env      # set DATABASE_URL (e.g. a Neon dev branch) and ADMIN_PASSWORD
npm run migrate
npm run dev               # http://localhost:3000
npm test                  # starts an embedded Postgres automatically
```

## Deploy (Render + Neon)

1. **Neon**: create a project and database. Copy the connection string (keep `?sslmode=require`).
2. **Render**: New → Blueprint → this repo. `render.yaml` defines one Web Service.
   Set the secret env vars `DATABASE_URL` and `ADMIN_PASSWORD` in the dashboard.
3. Each start runs `npm run migrate` (forward-only SQL files in `migrations/`, tracked in
   `schema_migrations`), then `server.ts`.
4. Verify:
   - `https://<service>.onrender.com/` shows the Hebrew RTL home page, with "מחובר" at the bottom
     (the page opened `/ws` and got an `echo` reply).
   - `https://<service>.onrender.com/api/health` returns `{"status":"ok","schemaVersion":"<newest file in migrations/>",...}`,
     which proves the database is reachable and migrated.
   - If `schemaVersion` is older than the newest file in `migrations/`, the service is not running the
     current `main`: in the Render dashboard, check that Auto-Deploy is on for `main`, and look under
     Events for a failed build or start (a failed deploy keeps the previous version live). Then run
     Manual Deploy → "Deploy latest commit".

Keep the service on a single instance: WebSocket connections are held in memory.
