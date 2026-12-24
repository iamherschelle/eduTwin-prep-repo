// TEAM_002: auth service handling signup, login, logout, and hashed opaque session tokens
import { eq } from "drizzle-orm";
import type { UserDto } from "../../shared/types";
import type { Db } from "../db";
import { sessions, users } from "../db/schema";
import { AppError, getPgErrorCode } from "../middleware/errorHandler";

export const SESSION_COOKIE_NAME = "session";
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function hashToken(token: string): string {
  return new Bun.CryptoHasher("sha256").update(token).digest("hex");
}

function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function toUserDto(row: typeof users.$inferSelect): UserDto {
  return {
    id: row.id,
    email: row.email,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface SessionResult {
  user: UserDto;
  token: string;
  expiresAt: Date;
}

export function createAuthService(db: Db) {
  async function createSession(userId: string): Promise<{ token: string; expiresAt: Date }> {
    const token = generateToken();
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await db.insert(sessions).values({
      userId,
      tokenHash: hashToken(token),
      expiresAt,
    });
    return { token, expiresAt };
  }

  async function signup(email: string, password: string): Promise<SessionResult> {
    const normalizedEmail = email.trim().toLowerCase();
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (existing.length > 0) {
      throw new AppError(409, "EMAIL_TAKEN", "An account with this email already exists");
    }

    const passwordHash = await Bun.password.hash(password, { algorithm: "argon2id" });
    let created: typeof users.$inferSelect;
    try {
      const [row] = await db
        .insert(users)
        .values({ email: normalizedEmail, passwordHash })
        .returning();
      created = row;
    } catch (err) {
      if (getPgErrorCode(err) === "23505") {
        throw new AppError(409, "EMAIL_TAKEN", "An account with this email already exists");
      }
      throw err;
    }

    const { token, expiresAt } = await createSession(created.id);
    return { user: toUserDto(created), token, expiresAt };
  }

  async function login(email: string, password: string): Promise<SessionResult> {
    const normalizedEmail = email.trim().toLowerCase();
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, normalizedEmail))
      .limit(1);

    if (!user) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const valid = await Bun.password.verify(password, user.passwordHash);
    if (!valid) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const { token, expiresAt } = await createSession(user.id);
    return { user: toUserDto(user), token, expiresAt };
  }

  async function logout(token: string | undefined): Promise<void> {
    if (!token) return;
    await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  }

  async function getSessionUser(token: string | undefined): Promise<UserDto | null> {
    if (!token) return null;
    const [row] = await db
      .select({
        sessionId: sessions.id,
        expiresAt: sessions.expiresAt,
        user: users,
      })
      .from(sessions)
      .innerJoin(users, eq(sessions.userId, users.id))
      .where(eq(sessions.tokenHash, hashToken(token)))
      .limit(1);

    if (!row) return null;
    if (row.expiresAt.getTime() <= Date.now()) {
      await db.delete(sessions).where(eq(sessions.id, row.sessionId));
      return null;
    }
    return toUserDto(row.user);
  }

  return { signup, login, logout, getSessionUser };
}

export type AuthService = ReturnType<typeof createAuthService>;
