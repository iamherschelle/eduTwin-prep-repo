// TEAM_006: tests for shared dueDateSchema validation and item due-date API behavior
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { like } from "drizzle-orm";
import { createApp } from "../src/server/app";
import { createDb } from "../src/server/db";
import { users } from "../src/server/db/schema";
import { dueDateSchema } from "../src/shared/schemas";

const TEST_DOMAIN = "@due-test.local";
const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

function extractSessionCookie(res: Response): string {
  const raw = res.headers.get("set-cookie") ?? "";
  const match = raw.match(/(?:^|,\s*)(session=[^;]+)/);
  return match ? match[1] : "";
}

describe("dueDateSchema", () => {
  test("accepts real ISO calendar dates including leap days", () => {
    expect(dueDateSchema.safeParse("2026-12-31").success).toBe(true);
    expect(dueDateSchema.safeParse("2024-02-29").success).toBe(true);
  });

  test("rejects impossible or malformed dates", () => {
    for (const bad of ["2026-02-29", "2026-02-30", "2026-13-01", "12/31/2026", ""]) {
      expect(dueDateSchema.safeParse(bad).success).toBe(false);
    }
  });
});

suite("due dates API", () => {
  const { db, close } = createDb(url ?? "postgres://unused");
  const app = createApp({ db, clientDir: "./dist/client", isProd: false });

  async function cleanup() {
    await db.delete(users).where(like(users.email, `%${TEST_DOMAIN}`));
  }

  beforeEach(cleanup);
  afterAll(async () => {
    await cleanup();
    await close();
  });

  async function signup(localPart: string): Promise<string> {
    const res = await app.request("/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: `${localPart}${TEST_DOMAIN}`, password: "password123" }),
    });
    expect(res.status).toBe(201);
    return extractSessionCookie(res);
  }

  function reqJson(method: string, path: string, cookie: string, body?: unknown) {
    const headers: Record<string, string> = { Cookie: cookie };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    return app.request(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  test("owner can set, change, and clear an item's due date", async () => {
    const cookie = await signup("owner");
    const listId = (await (await reqJson("POST", "/api/lists", cookie, { name: "Deadlines" })).json()).list.id;

    const createRes = await reqJson("POST", `/api/lists/${listId}/items`, cookie, {
      text: "File taxes",
      dueDate: "2026-04-15",
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).item;
    expect(created.dueDate).toBe("2026-04-15");

    const changeRes = await reqJson("PATCH", `/api/lists/${listId}/items/${created.id}`, cookie, {
      dueDate: "2026-05-01",
    });
    expect(changeRes.status).toBe(200);
    expect((await changeRes.json()).item.dueDate).toBe("2026-05-01");

    const clearRes = await reqJson("PATCH", `/api/lists/${listId}/items/${created.id}`, cookie, {
      dueDate: null,
    });
    expect(clearRes.status).toBe(200);
    expect((await clearRes.json()).item.dueDate).toBeNull();

    const listRes = await reqJson("GET", `/api/lists/${listId}/items`, cookie);
    expect((await listRes.json()).items[0].dueDate).toBeNull();
  }, 60_000);

  test("rejects invalid due dates on POST and PATCH with VALIDATION_ERROR", async () => {
    const cookie = await signup("val");
    const listId = (await (await reqJson("POST", "/api/lists", cookie, { name: "Checks" })).json()).list.id;

    const badPost = await reqJson("POST", `/api/lists/${listId}/items`, cookie, {
      text: "Bad date",
      dueDate: "2026-02-30",
    });
    expect(badPost.status).toBe(400);
    expect((await badPost.json()).error.code).toBe("VALIDATION_ERROR");

    const ok = await reqJson("POST", `/api/lists/${listId}/items`, cookie, { text: "Good item" });
    const itemId = (await ok.json()).item.id;

    const badPatch = await reqJson("PATCH", `/api/lists/${listId}/items/${itemId}`, cookie, {
      dueDate: "not-a-date",
    });
    expect(badPatch.status).toBe(400);
    expect((await badPatch.json()).error.code).toBe("VALIDATION_ERROR");
  }, 60_000);
});
