// TEAM_008: external-behavior tests for list sharing and owner/collaborator/stranger ACL matrix
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { like } from "drizzle-orm";
import { createApp } from "../src/server/app";
import { createDb } from "../src/server/db";
import { users } from "../src/server/db/schema";

const TEST_DOMAIN = "@share-test.local";
const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

function extractSessionCookie(res: Response): string {
  const raw = res.headers.get("set-cookie") ?? "";
  const match = raw.match(/(?:^|,\s*)(session=[^;]+)/);
  return match ? match[1] : "";
}

suite("list sharing API", () => {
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

  async function signup(localPart: string) {
    const email = `${localPart}${TEST_DOMAIN}`;
    const res = await app.request("/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: "password123" }),
    });
    expect(res.status).toBe(201);
    const { user } = await res.json();
    return { email, userId: user.id as string, cookie: extractSessionCookie(res) };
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

  test("invite validation handles unknown email (404), self (400), and idempotent duplicate", async () => {
    const owner = await signup("owner");
    const collab = await signup("collab");
    const listId = (await (await reqJson("POST", "/api/lists", owner.cookie, { name: "Shared" })).json()).list.id;

    const unknown = await reqJson("POST", `/api/lists/${listId}/collaborators`, owner.cookie, {
      email: `nobody${TEST_DOMAIN}`,
    });
    expect(unknown.status).toBe(404);
    expect((await unknown.json()).error.code).toBe("USER_NOT_FOUND");

    const self = await reqJson("POST", `/api/lists/${listId}/collaborators`, owner.cookie, {
      email: owner.email,
    });
    expect(self.status).toBe(400);
    expect((await self.json()).error.code).toBe("CANNOT_SHARE_WITH_SELF");

    const inv1 = await reqJson("POST", `/api/lists/${listId}/collaborators`, owner.cookie, {
      email: collab.email.toUpperCase(),
    });
    expect(inv1.status).toBe(201);
    expect((await inv1.json()).collaborator.userId).toBe(collab.userId);

    const inv2 = await reqJson("POST", `/api/lists/${listId}/collaborators`, owner.cookie, {
      email: collab.email,
    });
    expect(inv2.status).toBe(201);

    const listRes = await reqJson("GET", `/api/lists/${listId}/collaborators`, owner.cookie);
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).collaborators).toHaveLength(1);
  });

  test("enforces owner / collaborator / stranger permission matrix and revokes cleanly", async () => {
    const owner = await signup("own");
    const collab = await signup("col");
    const stranger = await signup("str");

    const listId = (await (await reqJson("POST", "/api/lists", owner.cookie, { name: "Team" })).json()).list.id;
    await reqJson("POST", `/api/lists/${listId}/collaborators`, owner.cookie, { email: collab.email });

    // Collaborator sees shared list with isOwner: false and accurate openCount
    const itemA = (await (await reqJson("POST", `/api/lists/${listId}/items`, owner.cookie, { text: "A" })).json()).item;
    const collabLists = (await (await reqJson("GET", "/api/lists", collab.cookie)).json()).lists;
    expect(collabLists).toHaveLength(1);
    expect(collabLists[0].id).toBe(listId);
    expect(collabLists[0].isOwner).toBe(false);
    expect(collabLists[0].openCount).toBe(1);

    // Collaborator can read list and add/edit/toggle/reorder/clear items
    expect((await reqJson("GET", `/api/lists/${listId}`, collab.cookie)).status).toBe(200);
    const itemB = (await (await reqJson("POST", `/api/lists/${listId}/items`, collab.cookie, { text: "B" })).json()).item;
    expect((await reqJson("PATCH", `/api/lists/${listId}/items/${itemA.id}`, collab.cookie, { text: "A2", done: true })).status).toBe(200);
    expect((await reqJson("PUT", `/api/lists/${listId}/items/order`, collab.cookie, { itemIds: [itemB.id, itemA.id] })).status).toBe(200);
    expect((await reqJson("DELETE", `/api/lists/${listId}/items/completed`, collab.cookie)).status).toBe(200);

    // Collaborator gets 403 FORBIDDEN on owner-only actions
    expect((await reqJson("PATCH", `/api/lists/${listId}`, collab.cookie, { name: "Hijack" })).status).toBe(403);
    expect((await reqJson("DELETE", `/api/lists/${listId}`, collab.cookie)).status).toBe(403);
    expect((await reqJson("GET", `/api/lists/${listId}/collaborators`, collab.cookie)).status).toBe(403);
    expect((await reqJson("POST", `/api/lists/${listId}/collaborators`, collab.cookie, { email: stranger.email })).status).toBe(403);
    expect((await reqJson("DELETE", `/api/lists/${listId}/collaborators/${collab.userId}`, collab.cookie)).status).toBe(403);

    // Stranger gets 404 NOT_FOUND everywhere
    expect((await reqJson("GET", `/api/lists/${listId}`, stranger.cookie)).status).toBe(404);
    expect((await reqJson("GET", `/api/lists/${listId}/items`, stranger.cookie)).status).toBe(404);
    expect((await reqJson("GET", `/api/lists/${listId}/collaborators`, stranger.cookie)).status).toBe(404);

    // Owner removes collaborator -> collaborator immediately loses access
    const removeRes = await reqJson("DELETE", `/api/lists/${listId}/collaborators/${collab.userId}`, owner.cookie);
    expect(removeRes.status).toBe(200);
    expect((await (await reqJson("GET", "/api/lists", collab.cookie)).json()).lists).toHaveLength(0);
    expect((await reqJson("GET", `/api/lists/${listId}`, collab.cookie)).status).toBe(404);
    expect((await reqJson("GET", `/api/lists/${listId}/items`, collab.cookie)).status).toBe(404);
  });
});
