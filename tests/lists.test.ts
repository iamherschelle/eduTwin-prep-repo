// TEAM_003: external-behavior tests for list CRUD, validation, malformed IDs, and user isolation
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { like } from "drizzle-orm";
import { createApp } from "../src/server/app";
import { createDb } from "../src/server/db";
import { users } from "../src/server/db/schema";

const TEST_DOMAIN = "@lists-test.local";
const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

function extractSessionCookie(res: Response): string {
  const raw = res.headers.get("set-cookie") ?? "";
  const match = raw.match(/(?:^|,\s*)(session=[^;]+)/);
  return match ? match[1] : "";
}

suite("lists API", () => {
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

  test("unauthenticated GET and POST /api/lists return 401 UNAUTHORIZED", async () => {
    const getRes = await app.request("/api/lists");
    expect(getRes.status).toBe(401);
    expect((await getRes.json()).error.code).toBe("UNAUTHORIZED");

    const postRes = await app.request("/api/lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: "Groceries" }),
    });
    expect(postRes.status).toBe(401);
    expect((await postRes.json()).error.code).toBe("UNAUTHORIZED");
  }, 15_000);

  test("owner can create, list, fetch, rename, and delete a list", async () => {
    const cookie = await signup("owner");

    const createRes = await reqJson("POST", "/api/lists", cookie, { name: "  Groceries  " });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).list;
    expect(created.name).toBe("Groceries");
    expect(created.isOwner).toBe(true);

    const listRes = await reqJson("GET", "/api/lists", cookie);
    expect(listRes.status).toBe(200);
    const { lists } = await listRes.json();
    expect(lists).toHaveLength(1);
    expect(lists[0].id).toBe(created.id);

    const getRes = await reqJson("GET", `/api/lists/${created.id}`, cookie);
    expect(getRes.status).toBe(200);
    expect((await getRes.json()).list.name).toBe("Groceries");

    const renameRes = await reqJson("PATCH", `/api/lists/${created.id}`, cookie, { name: "Weekly Groceries" });
    expect(renameRes.status).toBe(200);
    expect((await renameRes.json()).list.name).toBe("Weekly Groceries");

    const deleteRes = await reqJson("DELETE", `/api/lists/${created.id}`, cookie);
    expect(deleteRes.status).toBe(200);

    const afterDelete = await reqJson("GET", `/api/lists/${created.id}`, cookie);
    expect(afterDelete.status).toBe(404);
    expect((await afterDelete.json()).error.code).toBe("NOT_FOUND");
  }, 15_000);

  test("create and rename reject empty and >100 char names with VALIDATION_ERROR", async () => {
    const cookie = await signup("validator");

    const emptyCreate = await reqJson("POST", "/api/lists", cookie, { name: "   " });
    expect(emptyCreate.status).toBe(400);
    const emptyBody = await emptyCreate.json();
    expect(emptyBody.error.code).toBe("VALIDATION_ERROR");
    expect(emptyBody.error.details.name).toBeDefined();

    const longCreate = await reqJson("POST", "/api/lists", cookie, { name: "a".repeat(101) });
    expect(longCreate.status).toBe(400);
    expect((await longCreate.json()).error.code).toBe("VALIDATION_ERROR");

    const ok = await reqJson("POST", "/api/lists", cookie, { name: "Valid" });
    const listId = (await ok.json()).list.id;

    const emptyRename = await reqJson("PATCH", `/api/lists/${listId}`, cookie, { name: "" });
    expect(emptyRename.status).toBe(400);
    expect((await emptyRename.json()).error.code).toBe("VALIDATION_ERROR");

    const longRename = await reqJson("PATCH", `/api/lists/${listId}`, cookie, { name: "b".repeat(101) });
    expect(longRename.status).toBe(400);
    expect((await longRename.json()).error.code).toBe("VALIDATION_ERROR");
  }, 15_000);

  test("malformed list id returns 404 NOT_FOUND", async () => {
    const cookie = await signup("malformed");
    const res = await reqJson("GET", "/api/lists/not-a-uuid", cookie);
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe("NOT_FOUND");
  }, 15_000);

  test("another user cannot see, fetch, rename, or delete someone else's list", async () => {
    const cookieA = await signup("usera");
    const cookieB = await signup("userb");

    const createRes = await reqJson("POST", "/api/lists", cookieA, { name: "Private" });
    const listId = (await createRes.json()).list.id;

    const listB = await reqJson("GET", "/api/lists", cookieB);
    expect(listB.status).toBe(200);
    expect((await listB.json()).lists).toHaveLength(0);

    const getB = await reqJson("GET", `/api/lists/${listId}`, cookieB);
    expect(getB.status).toBe(404);
    expect((await getB.json()).error.code).toBe("NOT_FOUND");

    const patchB = await reqJson("PATCH", `/api/lists/${listId}`, cookieB, { name: "Stolen" });
    expect(patchB.status).toBe(404);
    expect((await patchB.json()).error.code).toBe("NOT_FOUND");

    const delB = await reqJson("DELETE", `/api/lists/${listId}`, cookieB);
    expect(delB.status).toBe(404);
    expect((await delB.json()).error.code).toBe("NOT_FOUND");
  }, 15_000);
});
