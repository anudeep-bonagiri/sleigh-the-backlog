import { assertAllowedUrl } from "./allowlist.ts";
import { redact } from "./redact.ts";

export type RunOptions = {
  /** Extra headers on every request, e.g. { "x-vercel-protection-bypass": "..." } for a protected Preview. */
  headers?: Record<string, string>;
  /** Per-request timeout. Default 15 s. */
  timeoutMs?: number;
};

export type Reply = {
  status: number;
  text: string;
  json: unknown;
  setCookies: string[];
  /** Content-Type without parameters, e.g. application/json. */
  contentType?: string;
};

export type Session = { user: string; cookie: string };

// A tiny HTTP client bound to one allowlisted base URL. Never follows redirects,
// so a response can not bounce the suite to another host.
export class Target {
  readonly base: URL;
  private readonly headers: Record<string, string>;
  private readonly timeoutMs: number;

  constructor(baseUrl: string, opts: RunOptions = {}) {
    this.base = assertAllowedUrl(baseUrl);
    this.headers = opts.headers ?? {};
    this.timeoutMs = opts.timeoutMs ?? 15_000;
  }

  async request(method: string, path: string, init: { session?: Session; body?: unknown } = {}): Promise<Reply> {
    const url = assertAllowedUrl(new URL(path, this.base));
    const headers: Record<string, string> = { ...this.headers, accept: "application/json, text/html" };
    if (init.session) headers.cookie = init.session.cookie;
    if (init.body !== undefined) headers["content-type"] = "application/json";
    // Two retries when a request hangs or the connection drops: a fresh Sandbox URL sometimes stalls on
    // its first connections (a scan at 3:52 PM lost both of two 15 s tries). A third failure throws.
    let res: Response;
    for (let attempt = 1; ; attempt++) {
      try {
        res = await fetch(url, {
          method,
          headers,
          body: init.body === undefined ? undefined : JSON.stringify(init.body),
          redirect: "manual",
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        break;
      } catch (e) {
        const name = (e as Error)?.name;
        if (attempt >= 3 || !(name === "TimeoutError" || name === "AbortError" || name === "TypeError")) throw e;
      }
    }
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return { status: res.status, text, json, setCookies: res.headers.getSetCookie(), contentType: (res.headers.get("content-type") ?? "").split(";")[0].trim() };
  }

  get(path: string, session?: Session): Promise<Reply> {
    return this.request("GET", path, { session });
  }

  post(path: string, body: unknown, session?: Session): Promise<Reply> {
    return this.request("POST", path, { session, body });
  }

  /** POST /api/login {user}; returns the session cookie or null with the reply for evidence. */
  async login(user: string): Promise<{ session: Session | null; reply: Reply }> {
    const reply = await this.post("/api/login", { user });
    const raw = reply.setCookies.find((c) => c.startsWith("session="));
    const cookie = raw ? raw.split(";")[0] : null;
    return { session: reply.status === 200 && cookie ? { user, cookie } : null, reply };
  }
}

export function ok2xx(status: number): boolean {
  return status >= 200 && status < 300;
}

/**
 * Short, single-line excerpt for evidence. HTML is reduced to text around `needle` when given.
 * Secrets are masked first, on the whole text, so the cut can not leave half a value that the rules
 * no longer recognize. Callers decide "got in" on the raw reply before they ask for a snippet.
 */
export function snippet(text: string, needle?: string, max = 300): string {
  const html = /^\s*<!DOCTYPE html|^\s*<html/i.test(text);
  let body = text;
  if (html) {
    body = text
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ");
  }
  body = redact(body);
  if (html) {
    const at = needle ? body.indexOf(needle) : -1;
    if (at >= 0) body = body.slice(Math.max(0, at - 120));
  }
  body = body.replace(/\s+/g, " ").trim();
  return body.length > max ? `${body.slice(0, max)}...` : body;
}

export function getPath(value: unknown, ...keys: string[]): unknown {
  let cur: unknown = value;
  for (const k of keys) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}
