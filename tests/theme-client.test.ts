// TEAM_009: unit tests for theme preference resolution and friendly API error messages
import { afterEach, describe, expect, test } from "bun:test";
import { ApiClientError, apiFetch } from "../src/client/api/client";
import { resolveInitialTheme } from "../src/client/context/ThemeContext";

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe("resolveInitialTheme", () => {
  test("stored preference overrides system preference", () => {
    expect(resolveInitialTheme("dark", false)).toBe("dark");
    expect(resolveInitialTheme("light", true)).toBe("light");
  });

  test("falls back to system preference when missing or invalid", () => {
    expect(resolveInitialTheme(null, true)).toBe("dark");
    expect(resolveInitialTheme(null, false)).toBe("light");
    expect(resolveInitialTheme("sepia", true)).toBe("dark");
    expect(resolveInitialTheme("sepia", false)).toBe("light");
  });
});

describe("apiFetch friendly errors", () => {
  test("maps network rejections to NETWORK_ERROR with a friendly message", async () => {
    globalThis.fetch = (() => Promise.reject(new TypeError("Failed to fetch"))) as unknown as typeof fetch;

    try {
      await apiFetch("/api/lists");
      throw new Error("expected apiFetch to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiClientError);
      const apiErr = err as ApiClientError;
      expect(apiErr.code).toBe("NETWORK_ERROR");
      expect(apiErr.message).toContain("Unable to reach the server");
    }
  });

  test("maps unstructured 5xx responses to a friendly server error message", async () => {
    globalThis.fetch = (() =>
      Promise.resolve(new Response("<html>502 Bad Gateway</html>", { status: 502 }))) as unknown as typeof fetch;

    try {
      await apiFetch("/api/lists");
      throw new Error("expected apiFetch to throw");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiClientError);
      const apiErr = err as ApiClientError;
      expect(apiErr.status).toBe(502);
      expect(apiErr.message).toContain("Something went wrong on our side");
    }
  });
});
