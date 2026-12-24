// TEAM_001: GET /api/health reports OK only when the database answers SELECT 1
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import type { Db } from "../db";

export function healthRoutes(db: Db) {
  const app = new Hono();
  app.get("/", async (c) => {
    try {
      await db.execute(sql`SELECT 1`);
      return c.json({ status: "ok" });
    } catch (err) {
      console.error("Health check failed", err);
      return c.json({ status: "error", error: "database unavailable" }, 503);
    }
  });
  return app;
}
