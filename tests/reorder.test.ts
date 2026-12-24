// TEAM_007: external-behavior tests for atomic item reordering, validation, conflicts, and auth
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { like } from "drizzle-orm";
import { createApp } from "../src/server/app";
import { createDb } from "../src/server/db";
import { users } from "../src/server/db/schema";

const TEST_DOMAIN = "@reorder-test.local";
const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

function extractSessionCookie(res: Response): string {
  const raw = res.headers.get("set-cookie") ?? "";
  const match = raw.match(/(?:^|,\s*)(session=[^;]+)/);
  return match ? match[1] : "";
}

suite("items reorder API", () => {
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

  test("reorders items atomically, persists after reload, and appends new items at the end", async () => {
    const cookie = await signup("owner");
    const listId = (await (await reqJson("POST", "/api/lists", cookie, { name: "Priority" })).json()).list.id;

    const a = (await (await reqJson("POST", `/api/lists/${listId}/items`, cookie, { text: "A" })).json()).item;
    const b = (await (await reqJson("POST", `/api/lists/${listId}/items`, cookie, { text: "B" })).json()).item;
    const c = (await (await reqJson("POST", `/api/lists/${listId}/items`, cookie, { text: "C" })).json()).item;

    const reorderRes = await reqJson("PUT", `/api/lists/${listId}/items/order`, cookie, {
      itemIds: [c.id, a.id, b.id],
    });
    expect(reorderRes.status).toBe(200);
    const reordered = (await reorderRes.json()).items;
    expect(reordered.map((i: { id: string }) => i.id)).toEqual([c.id, a.id, b.id]);
    expect(reordered.map((i: { position: number }) => i.position)).toEqual([0, 1, 2]);

    const reloaded = (await (await reqJson("GET", `/api/lists/${listId}/items`, cookie)).json()).items;
    expect(reloaded.map((i: { id: string }) => i.id)).toEqual([c.id, a.id, b.id]);

    const d = (await (await reqJson("POST", `/api/lists/${listId}/items`, cookie, { text: "D" })).json()).item;
    expect(d.position).toBe(3);
  }, 60_000);

  test("rejects malformed UUIDs and duplicates with 400 VALIDATION_ERROR", async () => {
    const cookie = await signup("val");
    const listId = (await (await reqJson("POST", "/api/lists", cookie, { name: "Bad" })).json()).list.id;

    const badUuid = await reqJson("PUT", `/api/lists/${listId}/items/order`, cookie, {
      itemIds: ["not-a-uuid"],
    });
    expect(badUuid.status).toBe(400);
    expect((await badUuid.json()).error.code).toBe("VALIDATION_ERROR");

    const dupId = "00000000-0000-0000-0000-000000000001";
    const dup = await reqJson("PUT", `/api/lists/${listId}/items/order`, cookie, {
      itemIds: [dupId, dupId],
    });
    expect(dup.status).toBe(400);
    expect((await dup.json()).error.code).toBe("VALIDATION_ERROR");
  }, 30_000);

  test("rejects missing or foreign item IDs with 409 ORDER_CONFLICT without mutating order", async () => {
    const cookie = await signup("conflict");
    const list1 = (await (await reqJson("POST", "/api/lists", cookie, { name: "One" })).json()).list.id;
    const list2 = (await (await reqJson("POST", "/api/lists", cookie, { name: "Two" })).json()).list.id;

    const a = (await (await reqJson("POST", `/api/lists/${list1}/items`, cookie, { text: "A" })).json()).item;
    const b = (await (await reqJson("POST", `/api/lists/${list1}/items`, cookie, { text: "B" })).json()).item;
    const other = (await (await reqJson("POST", `/api/lists/${list2}/items`, cookie, { text: "Other" })).json()).item;

    const missing = await reqJson("PUT", `/api/lists/${list1}/items/order`, cookie, {
      itemIds: [a.id],
    });
    expect(missing.status).toBe(409);
    expect((await missing.json()).error.code).toBe("ORDER_CONFLICT");

    const foreign = await reqJson("PUT", `/api/lists/${list1}/items/order`, cookie, {
      itemIds: [a.id, other.id],
    });
    expect(foreign.status).toBe(409);
    expect((await foreign.json()).error.code).toBe("ORDER_CONFLICT");

    const unchanged = (await (await reqJson("GET", `/api/lists/${list1}/items`, cookie)).json()).items;
    expect(unchanged.map((i: { id: string }) => i.id)).toEqual([a.id, b.id]);
  }, 60_000);

  test("enforces 401 for unauthenticated and 404 for another user", async () => {
    const cookieA = await signup("usera");
    const cookieB = await signup("userb");
    const listId = (await (await reqJson("POST", "/api/lists", cookieA, { name: "Private" })).json()).list.id;

    const unauth = await app.request(`/api/lists/${listId}/items/order`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ itemIds: [] }),
    });
    expect(unauth.status).toBe(401);
    expect((await unauth.json()).error.code).toBe("UNAUTHORIZED");

    const stranger = await reqJson("PUT", `/api/lists/${listId}/items/order`, cookieB, {
      itemIds: [],
    });
    expect(stranger.status).toBe(404);
    expect((await stranger.json()).error.code).toBe("NOT_FOUND");
  }, 30_000);
});
