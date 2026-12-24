// TEAM_002: typed fetch wrapper with session cookies and 401 redirect to /login
// TEAM_009: map network and unstructured 5xx errors to friendly messages
import type { ApiErrorResponse } from "../../shared/types";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, string[]>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, string[]>,
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ApiFetchOptions extends RequestInit {
  redirectOn401?: boolean;
}

const PUBLIC_AUTH_PATHS = new Set(["/login", "/signup"]);

function isErrorResponse(data: unknown): data is ApiErrorResponse {
  if (!data || typeof data !== "object") return false;
  const err = (data as { error?: unknown }).error;
  if (!err || typeof err !== "object") return false;
  const body = err as { code?: unknown; message?: unknown };
  return typeof body.code === "string" && typeof body.message === "string";
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const { redirectOn401 = true, headers, body, ...rest } = options;
  const mergedHeaders = new Headers(headers);
  if (body !== undefined && !mergedHeaders.has("Content-Type")) {
    mergedHeaders.set("Content-Type", "application/json");
  }

  let res: Response;
  try {
    res = await fetch(path, {
      ...rest,
      body,
      headers: mergedHeaders,
      credentials: "include",
    });
  } catch {
    throw new ApiClientError(
      0,
      "NETWORK_ERROR",
      "Unable to reach the server. Please check your connection and try again.",
    );
  }

  const text = await res.text();
  let payload: unknown = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = null;
    }
  }

  if (!res.ok) {
    if (
      res.status === 401 &&
      redirectOn401 &&
      typeof window !== "undefined" &&
      !PUBLIC_AUTH_PATHS.has(window.location.pathname)
    ) {
      window.location.assign("/login");
    }

    if (isErrorResponse(payload)) {
      throw new ApiClientError(
        res.status,
        payload.error.code,
        payload.error.message,
        payload.error.details,
      );
    }
    const fallbackMessage =
      res.status >= 500
        ? "Something went wrong on our side. Please try again."
        : res.statusText || "Request failed. Please try again.";
    throw new ApiClientError(res.status, "REQUEST_FAILED", fallbackMessage);
  }

  return payload as T;
}
