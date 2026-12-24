// TEAM_002: HTTP routes for signup, login, logout, and current session user
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { loginSchema, signupSchema } from "../../shared/schemas";
import type { Db } from "../db";
import { createRequireAuth, type AuthVariables } from "../middleware/auth";
import { AppError } from "../middleware/errorHandler";
import { SESSION_COOKIE_NAME, createAuthService } from "../services/auth.service";

export interface AuthRouteOptions {
  isProd: boolean;
}

async function readJsonBody(c: Context): Promise<unknown> {
  try {
    return await c.req.json();
  } catch (err) {
    throw new AppError(400, "INVALID_JSON", "Request body must be valid JSON");
  }
}

function setSessionCookie(c: Context, token: string, expiresAt: Date, isProd: boolean) {
  setCookie(c, SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: isProd,
    expires: expiresAt,
  });
}

export function authRoutes(db: Db, opts: AuthRouteOptions) {
  const app = new Hono<{ Variables: AuthVariables }>();
  const authService = createAuthService(db);
  const requireAuth = createRequireAuth(authService);

  app.post("/signup", async (c) => {
    const input = signupSchema.parse(await readJsonBody(c));
    const { user, token, expiresAt } = await authService.signup(input.email, input.password);
    setSessionCookie(c, token, expiresAt, opts.isProd);
    return c.json({ user }, 201);
  });

  app.post("/login", async (c) => {
    const input = loginSchema.parse(await readJsonBody(c));
    const { user, token, expiresAt } = await authService.login(input.email, input.password);
    setSessionCookie(c, token, expiresAt, opts.isProd);
    return c.json({ user }, 200);
  });

  app.post("/logout", async (c) => {
    const token = getCookie(c, SESSION_COOKIE_NAME);
    await authService.logout(token);
    deleteCookie(c, SESSION_COOKIE_NAME, { path: "/" });
    return c.json({ ok: true }, 200);
  });

  app.get("/me", requireAuth, (c) => {
    return c.json({ user: c.get("user") }, 200);
  });

  return app;
}
