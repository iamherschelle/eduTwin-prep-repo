// TEAM_001: app factory with injected dependencies so tests can call app.request() with no port
// TEAM_002: register central error handler and mount /api/auth routes
// TEAM_003: mount /api/lists routes
// TEAM_004: mount /api/lists/:listId/items routes before /api/lists
import { Hono } from "hono";
import { serveStatic } from "hono/bun";
import type { Db } from "./db";
import { errorHandler } from "./middleware/errorHandler";
import { authRoutes } from "./routes/auth.routes";
import { healthRoutes } from "./routes/health.routes";
import { itemsRoutes } from "./routes/items.routes";
import { listsRoutes } from "./routes/lists.routes";

export interface AppDeps {
  db: Db;
  clientDir: string;
  isProd?: boolean;
}

export function createApp({ db, clientDir, isProd = false }: AppDeps) {
  const app = new Hono();
  app.onError(errorHandler);
  app.route("/api/health", healthRoutes(db));
  app.route("/api/auth", authRoutes(db, { isProd }));
  app.route("/api/lists/:listId/items", itemsRoutes(db));
  app.route("/api/lists", listsRoutes(db));
  app.all("/api/*", (c) => c.json({ error: { code: "NOT_FOUND", message: "Not found" } }, 404));
  app.use("/*", serveStatic({ root: clientDir }));
  app.get("*", serveStatic({ root: clientDir, path: "index.html" }));
  return app;
}
