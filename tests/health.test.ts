// TEAM_001: external-behaviour tests for env validation and the health endpoint
import { afterAll, describe, expect, test } from "bun:test";
import { createApp } from "../src/server/app";
import { EnvError, parseEnv } from "../src/server/config/env";
import { createDb, type Db } from "../src/server/db";

const url = process.env.DATABASE_URL;

describe("env validation", () => {
  test("fails with a clear message when DATABASE_URL is missing", () => {
    expect(() => parseEnv({})).toThrow(EnvError);
    expect(() => parseEnv({})).toThrow(/DATABASE_URL/);
  });

  test("applies defaults", () => {
    const env = parseEnv({ DATABASE_URL: "postgres://u:p@localhost:5432/db" });
    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe("development");
  });
});

describe("health endpoint", () => {
  test("returns 503 when the database is unreachable", async () => {
    const broken = {
      execute: async () => {
        throw new Error("connection refused");
      },
    } as unknown as Db;
    const res = await createApp({ db: broken, clientDir: "./dist/client" }).request("/api/health");
    expect(res.status).toBe(503);
    expect((await res.json()).status).toBe("error");
  });

  const live = url ? describe : describe.skip;
  live("against a real database", () => {
    const real = createDb(url ?? "postgres://unused");
    afterAll(() => real.close());

    test("returns ok when the database answers", async () => {
      const res = await createApp({ db: real.db, clientDir: "./dist/client" }).request("/api/health");
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ status: "ok" });
    });
  });
});
