// TEAM_002: session-cookie auth middleware that injects the authenticated user into context
import { getCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import type { UserDto } from "../../shared/types";
import { SESSION_COOKIE_NAME, type AuthService } from "../services/auth.service";
import { AppError } from "./errorHandler";

export interface AuthVariables {
  user: UserDto;
}

export function createRequireAuth(authService: AuthService) {
  return createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    const token = getCookie(c, SESSION_COOKIE_NAME);
    const user = await authService.getSessionUser(token);
    if (!user) {
      throw new AppError(401, "UNAUTHORIZED", "Authentication required");
    }
    c.set("user", user);
    await next();
  });
}
