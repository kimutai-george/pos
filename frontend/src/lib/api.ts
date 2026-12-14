import type { Session } from "./types";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8001/api/v1";
// The API origin without the versioned prefix, so relative paths returned by
// the backend (e.g. "/uploads/xxx.png") resolve regardless of NEXT_PUBLIC_API_URL.
const API_ORIGIN = BASE.replace(/\/api\/v\d+\/?$/, "");

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Pull a readable message out of FastAPI's error shapes. */
function messageFrom(status: number, body: unknown): string {
  if (body && typeof body === "object" && "detail" in body) {
    const detail = (body as { detail: unknown }).detail;
    if (typeof detail === "string") return detail;
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0] as { msg?: string; loc?: string[] };
      const field = first.loc?.slice(1).join(".");
      return field ? `${field}: ${first.msg ?? "invalid"}` : (first.msg ?? "Invalid input");
    }
  }
  if (status === 401) return "Your session has expired. Please sign in again.";
  return `Request failed (${status})`;
}

async function raw<T>(path: string, init: RequestInit = {}): Promise<T> {
  // FormData bodies (file uploads) need the browser to set their own
  // multipart boundary — forcing JSON here would break the upload.
  const isFormData = typeof FormData !== "undefined" && init.body instanceof FormData;
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    // Auth is httpOnly cookies, not a header — no JS ever touches the token,
    // which is the whole point of moving off localStorage.
    credentials: "include",
    headers: {
      ...(isFormData ? {} : { "Content-Type": "application/json" }),
      ...(init.headers ?? {}),
    },
  });

  if (res.status === 204) return undefined as T;

  const text = await res.text();
  const body = text ? JSON.parse(text) : null;

  if (!res.ok) throw new ApiError(res.status, messageFrom(res.status, body));
  return body as T;
}

let redirecting = false;

/** Hard-navigates to /login, remembering where the user was so they land
 * back there after signing in. A full navigation (not router.push) so every
 * bit of stale client state gets wiped along with the dead session. */
function redirectToLogin() {
  if (typeof window === "undefined" || redirecting) return;
  if (window.location.pathname.startsWith("/login")) return;
  redirecting = true;
  const next = window.location.pathname + window.location.search;
  window.location.href = `/login?next=${encodeURIComponent(next)}`;
}

/**
 * Authenticated request. On a 401 it tries the refresh cookie once, so a
 * shift that runs longer than the access-token lifetime doesn't kick a
 * cashier out mid-sale. If the refresh itself fails, the session is truly
 * gone — every caller used to just show its own "session expired" error and
 * leave the user stranded on the page, so this redirects to /login instead
 * of leaving that to each call site.
 */
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  try {
    return await raw<T>(path, init);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 401) throw err;
    if (path === "/auth/refresh") {
      redirectToLogin();
      throw err; // don't try to refresh the refresh call itself
    }

    try {
      await raw("/auth/refresh", { method: "POST" });
    } catch {
      redirectToLogin();
      throw err;
    }
    return await raw<T>(path, init);
  }
}

export const get = <T,>(path: string) => api<T>(path);
export const post = <T,>(path: string, body?: unknown) =>
  api<T>(path, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
export const patch = <T,>(path: string, body: unknown) =>
  api<T>(path, { method: "PATCH", body: JSON.stringify(body) });
export const del = <T,>(path: string) => api<T>(path, { method: "DELETE" });

/** Signs in and returns the resulting session — the server sets the auth
 * cookies as a side effect, so there's nothing else to store. */
export async function login(email: string, password: string) {
  return raw<Session>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export async function logout() {
  await api("/auth/logout", { method: "POST" }).catch(() => {
    /* best-effort: the cookies get cleared server-side either way */
  });
}

/** Uploads a product photo and returns its URL (relative, resolve with `imageSrc`). */
export function uploadImage(file: File) {
  const form = new FormData();
  form.append("file", file);
  return api<{ url: string }>("/products/image", { method: "POST", body: form });
}

/** Uploads a shop logo and returns its URL, same upload-first-attach-second
 * flow as a product photo. */
export function uploadShopLogo(shopId: number, file: File) {
  const form = new FormData();
  form.append("file", file);
  return api<{ url: string }>(`/shops/${shopId}/logo`, { method: "POST", body: form });
}

/** Resolves a stored image path (e.g. "/uploads/x.png") against the API's
 * origin, so it renders regardless of which port the frontend runs on. */
export function imageSrc(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  if (/^https?:\/\//.test(path)) return path;
  return `${API_ORIGIN}${path}`;
}
