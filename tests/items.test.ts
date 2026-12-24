// TEAM_004: external-behavior tests for item CRUD, done toggle, validation, and ownership enforcement
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { like } from "drizzle-orm";
import { createApp } from "../src/server/app";
import { createDb } from "../src/server/db";
import { users } from "../src/server/db/schema";

const TEST_DOMAIN = "@items-test.local";
const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

function extractSessionCookie(res: Response): string {
  const raw = res.headers.get("set-cookie") ?? "";
  const match = raw.match(/(?:^|,\s*)(session=[^;]+)/);
  return match ? match[1] : "";
}

suite("items API", () => {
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

  async function createList(cookie: string, name: string): Promise<string> {
    const res = await reqJson("POST", "/api/lists", cookie, { name });
    expect(res.status).toBe(201);
    return (await res.json()).list.id;
  }

  test("unauthenticated GET and POST /api/lists/:listId/items return 401 UNAUTHORIZED", async () => {
    const getRes = await app.request("/api/lists/00000000-0000-0000-0000-000000000000/items");
    expect(getRes.status).toBe(401);
    expect((await getRes.json()).error.code).toBe("UNAUTHORIZED");

    const postRes = await app.request("/api/lists/00000000-0000-0000-0000-000000000000/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Milk" }),
    });
    expect(postRes.status).toBe(401);
    expect((await postRes.json()).error.code).toBe("UNAUTHORIZED");
  }, 20_000);

  test("owner can add, list in order, edit, toggle done, and delete items", async () => {
    const cookie = await signup("owner");
    const listId = await createList(cookie, "Groceries");

    const add1 = await reqJson("POST", `/api/lists/${listId}/items`, cookie, { text: "  Milk  " });
    expect(add1.status).toBe(201);
    const item1 = (await add1.json()).item;
    expect(item1.text).toBe("Milk");
    expect(item1.done).toBe(false);
    expect(item1.position).toBe(0);
    expect(item1.dueDate).toBeNull();

    const add2 = await reqJson("POST", `/api/lists/${listId}/items`, cookie, { text: "Bread" });
    expect(add2.status).toBe(201);
    const item2 = (await add2.json()).item;
    expect(item2.position).toBe(1);

    const listRes = await reqJson("GET", `/api/lists/${listId}/items`, cookie);
    expect(listRes.status).toBe(200);
    const items = (await listRes.json()).items;
    expect(items.map((i: { id: string }) => i.id)).toEqual([item1.id, item2.id]);

    const editRes = await reqJson("PATCH", `/api/lists/${listId}/items/${item1.id}`, cookie, {
      text: "Oat Milk",
    });
    expect(editRes.status).toBe(200);
    expect((await editRes.json()).item.text).toBe("Oat Milk");

    const doneRes = await reqJson("PATCH", `/api/lists/${listId}/items/${item1.id}`, cookie, {
      done: true,
    });
    expect(doneRes.status).toBe(200);
    expect((await doneRes.json()).item.done).toBe(true);

    const afterDone = await reqJson("GET", `/api/lists/${listId}/items`, cookie);
    const foundDone = (await afterDone.json()).items.find((i: { id: string }) => i.id === item1.id);
    expect(foundDone.done).toBe(true);
    expect(foundDone.text).toBe("Oat Milk");

    const undoneRes = await reqJson("PATCH", `/api/lists/${listId}/items/${item1.id}`, cookie, {
      done: false,
    });
    expect(undoneRes.status).toBe(200);
    expect((await undoneRes.json()).item.done).toBe(false);

    const delRes = await reqJson("DELETE", `/api/lists/${listId}/items/${item1.id}`, cookie);
    expect(delRes.status).toBe(200);

    const patchDeleted = await reqJson("PATCH", `/api/lists/${listId}/items/${item1.id}`, cookie, {
      done: true,
    });
    expect(patchDeleted.status).toBe(404);
    expect((await patchDeleted.json()).error.code).toBe("NOT_FOUND");

    const delAgain = await reqJson("DELETE", `/api/lists/${listId}/items/${item1.id}`, cookie);
    expect(delAgain.status).toBe(404);
    expect((await delAgain.json()).error.code).toBe("NOT_FOUND");
  }, 60_000);

  test("create and edit reject empty/whitespace text with VALIDATION_ERROR", async () => {
    const cookie = await signup("val");
    const listId = await createList(cookie, "Work");

    const badCreate = await reqJson("POST", `/api/lists/${listId}/items`, cookie, { text: "   " });
    expect(badCreate.status).toBe(400);
    expect((await badCreate.json()).error.code).toBe("VALIDATION_ERROR");

    const ok = await reqJson("POST", `/api/lists/${listId}/items`, cookie, { text: "Write report" });
    const itemId = (await ok.json()).item.id;

    const badEdit = await reqJson("PATCH", `/api/lists/${listId}/items/${itemId}`, cookie, {
      text: "",
    });
    expect(badEdit.status).toBe(400);
    expect((await badEdit.json()).error.code).toBe("VALIDATION_ERROR");
  }, 20_000);

  test("malformed listId or itemId returns 404 NOT_FOUND", async () => {
    const cookie = await signup("badid");
    const listId = await createList(cookie, "Errands");

    const badList = await reqJson("GET", "/api/lists/not-a-uuid/items", cookie);
    expect(badList.status).toBe(404);
    expect((await badList.json()).error.code).toBe("NOT_FOUND");

    const badItem = await reqJson("PATCH", `/api/lists/${listId}/items/not-a-uuid`, cookie, {
      done: true,
    });
    expect(badItem.status).toBe(404);
    expect((await badItem.json()).error.code).toBe("NOT_FOUND");
  }, 20_000);

  test("another user gets 404 NOT_FOUND for items in someone else's list", async () => {
    const cookieA = await signup("usera");
    const cookieB = await signup("userb");
    const listId = await createList(cookieA, "Private");

    const createRes = await reqJson("POST", `/api/lists/${listId}/items`, cookieA, {
      text: "Secret task",
    });
    const itemId = (await createRes.json()).item.id;

    const getB = await reqJson("GET", `/api/lists/${listId}/items`, cookieB);
    expect(getB.status).toBe(404);
    expect((await getB.json()).error.code).toBe("NOT_FOUND");

    const postB = await reqJson("POST", `/api/lists/${listId}/items`, cookieB, { text: "Sneak" });
    expect(postB.status).toBe(404);
    expect((await postB.json()).error.code).toBe("NOT_FOUND");

    const patchB = await reqJson("PATCH", `/api/lists/${listId}/items/${itemId}`, cookieB, {
      done: true,
    });
    expect(patchB.status).toBe(404);
    expect((await patchB.json()).error.code).toBe("NOT_FOUND");

    const delB = await reqJson("DELETE", `/api/lists/${listId}/items/${itemId}`, cookieB);
    expect(delB.status).toBe(404);
    expect((await delB.json()).error.code).toBe("NOT_FOUND");
  }, 20_000);
});
