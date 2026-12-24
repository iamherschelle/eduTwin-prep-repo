// TEAM_005: external-behavior tests for aggregated openCount and clear completed
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { like } from "drizzle-orm";
import { createApp } from "../src/server/app";
import { createDb } from "../src/server/db";
import { users } from "../src/server/db/schema";

const TEST_DOMAIN = "@counts-test.local";
const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

function extractSessionCookie(res: Response): string {
  const raw = res.headers.get("set-cookie") ?? "";
  const match = raw.match(/(?:^|,\s*)(session=[^;]+)/);
  return match ? match[1] : "";
}

suite("open counts and clear completed API", () => {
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

  test("openCount updates accurately across add, toggle, delete, and clear completed", async () => {
    const cookie = await signup("owner");

    const l1Res = await reqJson("POST", "/api/lists", cookie, { name: "List 1" });
    const l1 = (await l1Res.json()).list;
    expect(l1.openCount).toBe(0);

    const l2Res = await reqJson("POST", "/api/lists", cookie, { name: "List 2" });
    const l2 = (await l2Res.json()).list;
    expect(l2.openCount).toBe(0);

    const i1 = (await (await reqJson("POST", `/api/lists/${l1.id}/items`, cookie, { text: "Open A" })).json()).item;
    const i2 = (await (await reqJson("POST", `/api/lists/${l1.id}/items`, cookie, { text: "Done B" })).json()).item;
    const i3 = (await (await reqJson("POST", `/api/lists/${l1.id}/items`, cookie, { text: "Done C" })).json()).item;
    const l2Item = (await (await reqJson("POST", `/api/lists/${l2.id}/items`, cookie, { text: "Other done" })).json()).item;

    await reqJson("PATCH", `/api/lists/${l1.id}/items/${i2.id}`, cookie, { done: true });
    await reqJson("PATCH", `/api/lists/${l1.id}/items/${i3.id}`, cookie, { done: true });
    await reqJson("PATCH", `/api/lists/${l2.id}/items/${l2Item.id}`, cookie, { done: true });

    const allListsRes = await reqJson("GET", "/api/lists", cookie);
    expect(allListsRes.status).toBe(200);
    const allLists = (await allListsRes.json()).lists;
    expect(allLists.find((l: { id: string }) => l.id === l1.id).openCount).toBe(1);
    expect(allLists.find((l: { id: string }) => l.id === l2.id).openCount).toBe(0);

    const getL1 = await reqJson("GET", `/api/lists/${l1.id}`, cookie);
    expect((await getL1.json()).list.openCount).toBe(1);

    const clearRes = await reqJson("DELETE", `/api/lists/${l1.id}/items/completed`, cookie);
    expect(clearRes.status).toBe(200);
    const remaining = (await clearRes.json()).items;
    expect(remaining.map((i: { id: string }) => i.id)).toEqual([i1.id]);

    // Done item in List 2 must remain untouched
    const l2Items = (await (await reqJson("GET", `/api/lists/${l2.id}/items`, cookie)).json()).items;
    expect(l2Items.map((i: { id: string }) => i.id)).toEqual([l2Item.id]);

    // Deleting the remaining open item drops List 1 openCount to 0
    await reqJson("DELETE", `/api/lists/${l1.id}/items/${i1.id}`, cookie);
    const afterDel = (await (await reqJson("GET", `/api/lists/${l1.id}`, cookie)).json()).list;
    expect(afterDel.openCount).toBe(0);
  }, 60_000);

  test("clear completed enforces auth (401) and ownership (404)", async () => {
    const cookieA = await signup("usera");
    const cookieB = await signup("userb");
    const listId = (await (await reqJson("POST", "/api/lists", cookieA, { name: "Private" })).json()).list.id;

    const unauth = await app.request(`/api/lists/${listId}/items/completed`, { method: "DELETE" });
    expect(unauth.status).toBe(401);
    expect((await unauth.json()).error.code).toBe("UNAUTHORIZED");

    const foreign = await reqJson("DELETE", `/api/lists/${listId}/items/completed`, cookieB);
    expect(foreign.status).toBe(404);
    expect((await foreign.json()).error.code).toBe("NOT_FOUND");
  }, 30_000);
});
