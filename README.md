# Todo App

A full-stack multi-list to-do application with authentication, inline editing, due dates with overdue badges, drag-and-drop/keyboard reordering, open-item count badges, list sharing, dark/light themes, and a responsive mobile drawer.

## Stack

- **Runtime & Bundler:** Bun (`bun build` for client, `Bun.serve` for server, `bun test` for tests)
- **Backend:** Hono, Drizzle ORM, PostgreSQL (`postgres-js` with `prepare: false` for transaction-mode poolers such as Supabase)
- **Frontend:** React 19, React Router 7, CSS custom properties (light/dark themes + responsive drawer)
- **Validation & Types:** Shared Zod schemas and TypeScript DTOs in `src/shared/`
- **Auth:** `argon2id` password hashing (`Bun.password`) and SHA-256-hashed opaque session tokens in `sessions`, delivered via `HttpOnly`, `SameSite=Lax` cookies (7-day expiry, `Secure` in production)

## Reviewer / Test Accounts

After running `bun run db:seed`, the following accounts and sample lists are available:

| Role | Email | Password |
| --- | --- | --- |
| Primary reviewer (judge) | `judge@example.com` | `JudgePass123!` |
| Collaborator (shared on **Work**) | `alex@example.com` | `AlexPass123!` |

Sample lists seeded for `judge@example.com`:
- **Groceries** (4 items, including 1 done and 1 overdue)
- **Home Chores** (3 items, including 1 done)
- **Work** (3 items, including 1 done, shared with `alex@example.com`)

Override defaults via `SEED_JUDGE_EMAIL`, `SEED_JUDGE_PASSWORD`, `SEED_COLLAB_EMAIL`, and `SEED_COLLAB_PASSWORD`.

## Local Setup

1. **Install dependencies:**
   ```bash
   bun install
   ```
2. **Configure environment variables:**
   Copy `.env.example` to `.env` and set `DATABASE_URL` to a PostgreSQL database URL.
   ```bash
   cp .env.example .env
   ```
3. **Run database migrations:**
   ```bash
   bun run db:migrate
   ```
4. **Seed sample data (idempotent):**
   ```bash
   bun run db:seed
   ```
5. **Build the frontend & start the server:**
   ```bash
   bun run build:client
   bun run start
   ```
   For hot-reloading server development, run `bun run dev` (after running `bun run build:client` whenever client files change).
6. **Verify health & run checks:**
   - Health endpoint: `GET http://localhost:3000/api/health` (checks `SELECT 1` on Postgres)
   - Typecheck: `bun run typecheck`
   - Tests (against `DATABASE_URL`): `bun test --timeout 60000`

## Hosting (Railway, no Docker)

This project deploys directly on Railway using Bun without Docker. Configuration lives in `railway.json`:

- **Build command:** `bun install --frozen-lockfile && bun run build:client`
- **Start command:** `bun src/server/index.ts`
- **Health check path:** `/api/health`

Set the following environment variables in Railway:
- `DATABASE_URL` (required)
- `NODE_ENV=production` (enables `Secure` flag on session cookies)

Run migrations after provisioning the database:
```bash
bun run db:migrate
```
Optionally seed reviewer accounts:
```bash
bun run db:seed
```

## Known Issues & Out of Scope

- **No pending email invites:** Sharing requires the collaborator email to already have a registered account.
- **No real-time sync:** Changes made by a collaborator appear on reload or next action (no WebSockets/SSE).
- **Drag-and-drop on touch devices:** HTML5 drag-and-drop works on desktop browsers; touch and keyboard users should use the **↑** / **↓** reorder buttons.
- **Out of scope:** Password reset, email verification, OAuth/social login, rate limiting, recurring tasks, subtasks, tags, and attachments.
- **Remote pooler latency in tests:** When running tests against a remote Supabase pooler, pass `--timeout 60000` (or higher for the multi-step sharing matrix test).
