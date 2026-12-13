// Attacks may only hit hosts on this list. Checked before every request.
//   - localhost, 127.0.0.1, [::1]
//   - Vercel Sandbox domains: any host ending in .vercel.run
//   - elf-orders deployments: a single label starting with "elf-orders" under .vercel.app

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const SANDBOX_HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*\.vercel\.run$/;
const ELF_ORDERS_HOST = /^elf-orders[a-z0-9-]*\.vercel\.app$/;

export class HostNotAllowedError extends Error {
  constructor(target: string) {
    super(`refusing to attack ${target}: only localhost, *.vercel.run and elf-orders*.vercel.app are allowed`);
    this.name = "HostNotAllowedError";
  }
}

export function isAllowedHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return LOCAL_HOSTS.has(host) || SANDBOX_HOST.test(host) || ELF_ORDERS_HOST.test(host);
}

export function assertAllowedUrl(input: string | URL): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new HostNotAllowedError(String(input));
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new HostNotAllowedError(url.href);
  if (url.username || url.password) throw new HostNotAllowedError(url.href);
  if (!isAllowedHost(url.hostname)) throw new HostNotAllowedError(url.hostname);
  return url;
}
