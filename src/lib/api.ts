import { invoke, isTauri } from "@tauri-apps/api/core";

/**
 * The Rankyfy API. Sign-in gives a refresh token, kept on this device; each
 * access token comes from it and is renewed when the server says it expired.
 */

const ORIGIN = import.meta.env.DEV ? "" : (import.meta.env.VITE_API_URL || "https://api.rankyfy.com").replace(/\/+$/, "");
const SESSION_KEY = "rankyfy:desktop:session";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

interface Session {
  refresh: string;
  access?: string;
}

let session: Session | null = readSession();
let renewing: Promise<string> | null = null;
const signedOutListeners = new Set<() => void>();

function readSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

function writeSession(next: Session | null) {
  session = next;
  try {
    if (next) localStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* storage blocked: the session lasts until the app closes */
  }
}

export const hasSession = () => !!session?.refresh;

/** Called when the server no longer accepts this device's session. */
export function onSignedOut(listener: () => void): () => void {
  signedOutListeners.add(listener);
  return () => signedOutListeners.delete(listener);
}

/** The server's words for what went wrong. */
async function problem(res: Response): Promise<string> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* not JSON */
  }
  const b = body as { detail?: unknown; message?: unknown; error?: unknown } | null;
  const said = [b?.detail, b?.message, b?.error].find((v) => typeof v === "string") as string | undefined;
  if (res.status === 403 && /x-access-api-key|no api keys/i.test(said ?? "")) {
    return "Rankyfy does not recognise the desktop app yet. The server must list tauri://localhost in CORS_ORIGINS.";
  }
  if (typeof b?.detail === "string") return b.detail;
  if (Array.isArray(b?.detail) && typeof b.detail[0]?.msg === "string") return b.detail[0].msg;
  if (typeof b?.message === "string") return b.message;
  if (typeof b?.error === "string") return b.error;
  if (res.status === 403) return "This account cannot do that.";
  if (res.status >= 500) return "The server had a problem. Try again in a moment.";
  return `Request failed (${res.status})`;
}

/** Inside the desktop app, calls go through Rust, which names the app's origin to the server. */
async function sendNative(method: string, path: string, body: unknown, token?: string): Promise<Response> {
  let reply: { status: number; body: string };
  try {
    reply = await invoke<{ status: number; body: string }>("api", { method, path, body: body ?? null, token: token ?? null });
  } catch (err) {
    throw new ApiError(err === "timeout" ? "Rankyfy took too long to answer. Try again." : "Cannot reach Rankyfy. Check your connection.", 0);
  }
  const empty = reply.status === 204 || reply.status === 304;
  return new Response(empty ? null : reply.body, { status: reply.status, headers: { "Content-Type": "application/json" } });
}

async function send(method: string, path: string, body: unknown, token?: string): Promise<Response> {
  if (isTauri()) return sendNative(method, path, body, token);
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    return await fetch(`${ORIGIN}/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Cannot reach Rankyfy. Check your connection.", 0);
  }
}

/** A fresh access token from the refresh token. One at a time. */
function renew(): Promise<string> {
  if (!renewing) {
    renewing = (async () => {
      const refresh = session?.refresh;
      if (!refresh) throw new ApiError("Signed out", 401);
      const res = await send("POST", "/auth/token", { refresh_token: refresh });
      if (res.status === 400 || res.status === 401) {
        endSession();
        throw new ApiError("Your session ended. Sign in again.", 401);
      }
      if (!res.ok) throw new ApiError(await problem(res), res.status);
      const tokens = (await res.json()) as { access_token: string; refresh_token?: string };
      writeSession({ refresh: tokens.refresh_token || refresh, access: tokens.access_token });
      return tokens.access_token;
    })().finally(() => {
      renewing = null;
    });
  }
  return renewing;
}

function endSession() {
  const had = !!session;
  writeSession(null);
  if (had) signedOutListeners.forEach((listener) => listener());
}

/** A signed-in call. Renews the access token once if it has expired. */
export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let token = session?.access ?? (await renew());
  let res = await send(method, path, body, token);
  if (res.status === 401) {
    token = await renew();
    res = await send(method, path, body, token);
    if (res.status === 401) {
      endSession();
      throw new ApiError("Your session ended. Sign in again.", 401);
    }
  }
  if (!res.ok) throw new ApiError(await problem(res), res.status);
  if (res.status === 204) return undefined as T;
  const data = (await res.json()) as { success?: boolean; data?: T } | T;
  return ((data as { data?: T })?.data ?? data) as T;
}

/** Signs in with email and password and keeps the session on this device. */
export async function signIn(email: string, password: string): Promise<void> {
  const res = await send("POST", "/auth/login", { email: email.trim(), password, remember_me: true });
  if (!res.ok) {
    const message = await problem(res);
    if (/security check|captcha/i.test(message)) {
      throw new ApiError("Rankyfy wants a security check for this sign-in. Sign in once at agency.rankyfy.com, then try here again.", res.status);
    }
    throw new ApiError(message, res.status);
  }
  const { refresh_token } = (await res.json()) as { refresh_token: string };
  writeSession({ refresh: refresh_token });
  await renew();
}

export async function signOut(): Promise<void> {
  const current = session;
  writeSession(null);
  if (!current) return;
  try {
    await send("POST", "/auth/logout", { refresh_token: current.refresh, access_token: current.access }, current.access);
  } catch {
    /* already signed out here */
  }
}
