import { getSupabase } from "./supabase";

/**
 * fetch() that adds the signed-in user's Supabase access token as
 * `Authorization: Bearer <token>`, which the FastAPI backend requires.
 *
 * Do not set Content-Type yourself when the body is FormData;
 * the browser sets the multipart boundary.
 */
export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const { data } = await getSupabase().auth.getSession();
  const token = data.session?.access_token;

  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);

  return fetch(input, { ...init, headers });
}

/**
 * Turns a FastAPI error `detail` into readable text.
 * `detail` can be a string, a list of validation errors (HTTP 422), or an object.
 * Passing it straight to `new Error()` would show "[object Object]".
 */
export function formatApiError(detail: unknown, fallback: string): string {
  if (!detail) return fallback;
  if (typeof detail === "string") return detail;

  if (Array.isArray(detail)) {
    const parts = detail.map((item) => {
      if (typeof item === "string") return item;
      const entry = (item ?? {}) as Record<string, unknown>;
      const where = Array.isArray(entry.loc) ? entry.loc.join(".") : "";
      const msg = typeof entry.msg === "string" ? entry.msg : "";
      return [where, msg].filter(Boolean).join(": ") || JSON.stringify(item);
    });
    return parts.join("; ") || fallback;
  }

  if (typeof detail === "object") {
    const entry = detail as Record<string, unknown>;
    const msg = entry.message ?? entry.msg ?? entry.error;
    return typeof msg === "string" ? msg : JSON.stringify(detail);
  }

  return String(detail);
}
