// TEAM_002: external-behavior tests for signup, login, logout, session expiry, and 401 behavior
import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { eq, like } from "drizzle-orm";
import { createApp } from "../src/server/app";
import { createDb } from "../src/server/db";
import { sessions, users } from "../src/server/db/schema";

const TEST_DOMAIN = "@auth-test.local";
const url = process.env.DATABASE_URL;
const suite = url ? describe : describe.skip;

function extractSessionCookie(res: Response): string {
  const raw = res.headers.get("set-cookie") ?? "";
  const match = raw.match(/(?:^|,\s*)(session=[^;]+)/);
  return match ? match[1] : "";
}

suite("auth API", () => {
  const { db, close } = createDb(url ?? "postgres://unused");
  const app = createApp({ db, clientDir: "./dist/client", isProd: false });

  async function cleanupTestUsers() {
    await db.delete(users).where(like(users.email, `%${TEST_DOMAIN}`));
  }

  beforeEach(cleanupTestUsers);
  afterAll(async () => {
    await cleanupTestUsers();
    await close();
  });

  function postJson(path: string, body: unknown, cookie?: string) {
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (cookie) headers.Cookie = cookie;
    return app.request(path, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
  }

  test("signup creates user with hashed password, sets HTTP-only cookie, and /me returns user", async () => {
    const email = `alice${TEST_DOMAIN}`;
    const password = "correct-horse-battery-staple";

    const res = await postJson("/api/auth/signup", { email, password });
    expect(res.status).toBe(201);

    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    const cookie = extractSessionCookie(res);
    expect(cookie.startsWith("session=")).toBe(true);

    const data = await res.json();
    expect(data.user.email).toBe(email);
    expect(data.user.passwordHash).toBeUndefined();
    expect(typeof data.user.id).toBe("string");

    const [stored] = await db.select().from(users).where(eq(users.email, email)).limit(1);
    expect(stored).toBeDefined();
    expect(stored.passwordHash).not.toBe(password);
    expect(stored.passwordHash.startsWith("$argon2id$")).toBe(true);

    const meRes = await app.request("/api/auth/me", { headers: { Cookie: cookie } });
    expect(meRes.status).toBe(200);
    const meData = await meRes.json();
    expect(meData.user.email).toBe(email);
    expect(meData.user.passwordHash).toBeUndefined();
  }, 15_000);

  test("signup rejects invalid email and short password with VALIDATION_ERROR details", async () => {
    const res = await postJson("/api/auth/signup", { email: "not-an-email", password: "short" });
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error.code).toBe("VALIDATION_ERROR");
    expect(data.error.details.email).toBeDefined();
    expect(data.error.details.password).toBeDefined();
  });

  test("signup rejects duplicate email case-insensitively with 409 EMAIL_TAKEN", async () => {
    const email = `bob${TEST_DOMAIN}`;
    const first = await postJson("/api/auth/signup", { email, password: "password123" });
    expect(first.status).toBe(201);

    const dup = await postJson("/api/auth/signup", {
      email: `BOB${TEST_DOMAIN.toUpperCase()}`,
      password: "another-password123",
    });
    expect(dup.status).toBe(409);
    const data = await dup.json();
    expect(data.error.code).toBe("EMAIL_TAKEN");
  }, 15_000);

  test("login works case-insensitively and returns identical 401 for wrong password or unknown email", async () => {
    const email = `carol${TEST_DOMAIN}`;
    await postJson("/api/auth/signup", { email, password: "password123" });

    const ok = await postJson("/api/auth/login", {
      email: `Carol${TEST_DOMAIN}`,
      password: "password123",
    });
    expect(ok.status).toBe(200);
    expect(extractSessionCookie(ok).startsWith("session=")).toBe(true);

    const wrongPw = await postJson("/api/auth/login", { email, password: "wrong-password" });
    const unknown = await postJson("/api/auth/login", {
      email: `nobody${TEST_DOMAIN}`,
      password: "wrong-password",
    });

    expect(wrongPw.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrongPw.json()).toEqual(await unknown.json());
  }, 15_000);

  test("logout invalidates the session server-side", async () => {
    const signupRes = await postJson("/api/auth/signup", {
      email: `dave${TEST_DOMAIN}`,
      password: "password123",
    });
    const cookie = extractSessionCookie(signupRes);

    const logoutRes = await app.request("/api/auth/logout", {
      method: "POST",
      headers: { Cookie: cookie },
    });
    expect(logoutRes.status).toBe(200);

    const meRes = await app.request("/api/auth/me", { headers: { Cookie: cookie } });
    expect(meRes.status).toBe(401);
  }, 15_000);

  test("expired session returns 401 on /api/auth/me", async () => {
    const email = `eve${TEST_DOMAIN}`;
    const signupRes = await postJson("/api/auth/signup", { email, password: "password123" });
    const cookie = extractSessionCookie(signupRes);
    const { user } = await signupRes.json();

    await db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 60_000) })
      .where(eq(sessions.userId, user.id));

    const meRes = await app.request("/api/auth/me", { headers: { Cookie: cookie } });
    expect(meRes.status).toBe(401);
  }, 15_000);

  test("missing cookie on /api/auth/me returns 401", async () => {
    const res = await app.request("/api/auth/me");
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error.code).toBe("UNAUTHORIZED");
  });
});
