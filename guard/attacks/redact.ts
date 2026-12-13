// One redact() for every snippet and error text that leaves the process: run records, Board posts,
// pull request titles and bodies, commit messages and prompts. An attack decides "got in" on the raw
// response first. Only the text that is stored or posted is masked.
//
// Rule: a value that follows a key-like name (KEY, SECRET, TOKEN, PASSWORD, AUTH, COOKIE, any case), or
// that looks like a credential (known token prefixes, JWTs, long hex or base64), keeps its first 4
// characters. The rest becomes "[redacted]". A leak still reads as a leak:
//   "ELF_PAYMENTS_KEY":"demo-not-a-real-key"  ->  "ELF_PAYMENTS_KEY":"demo[redacted]"
// A value shorter than 8 characters keeps nothing. Running it twice changes nothing more.

const MARK = "[redacted]";

// Values an app prints in place of a secret. They are not secrets, and masking them would make a
// fixed response look like a leaking one.
const PLACEHOLDER =
  /^(?:\*+|x{3,}|\.{3,}|-+|\[[^\]]*\]|<[^>]*>|\(?(?:redacted|hidden|masked|removed|filtered|not set|unset|none|null|undefined|nil|true|false)\)?)$/i;

/** First 4 characters, then "[redacted]". Under 8 characters nothing is kept. Placeholders stay. */
export function mask(value: string): string {
  if (value === "" || value.endsWith(MARK) || PLACEHOLDER.test(value)) return value;
  return (value.length >= 8 ? value.slice(0, 4) : "") + MARK;
}

// Secrets this process holds are removed by exact value, whatever they look like.
const OWN_ENV = [
  "FACTORY_API_KEY",
  "BLOB_READ_WRITE_TOKEN",
  "VERCEL_OIDC_TOKEN",
  "VERCEL_TOKEN",
  "VERCEL_PROTECTION_BYPASS",
  "VERCEL_AUTOMATION_BYPASS_SECRET",
  "VERCEL_WEBHOOK_SECRET",
  "CRON_SECRET",
  "GH_TOKEN",
  "GITHUB_TOKEN",
];
const extraSecrets = new Set<string>();

/** A secret read at run time (the gh token, a key loaded later). redact() removes it by exact value. */
export function addSecret(value: string | null | undefined): void {
  if (value && value.length >= 8) extraSecrets.add(value);
}

function ownSecrets(): string[] {
  const all = [...extraSecrets];
  for (const name of OWN_ENV) {
    const v = process.env[name];
    if (v && v.length >= 8) all.push(v);
  }
  return all.sort((a, b) => b.length - a.length);
}

// Ids the worker made or was given: commit shas, task ids, pull request and Preview URLs. The shape
// rules leave them alone, so a commit sha is not taken for a hex token.
const known = new Set<string>();

export function allowLiteral(...values: (string | null | undefined)[]): void {
  for (const v of values) if (v && v.length >= 7) known.add(v);
}

function isKnown(s: string): boolean {
  for (const k of known) if (k.includes(s)) return true;
  return false;
}

// A name is key-like when one of its parts (split on _ . - and camelCase) is one of these words.
const KEY_PART =
  /^(?:.*key|.*token|.*secret|.*password|passwd|pass|pwd|.*auth|auth(?:orization|entication|n|z)|.*cookie|.*credentials?|session(?:id)?|sid)$/i;

export function isKeyLike(name: string): boolean {
  return name.split(/[_.\-\s]+|(?<=[a-z0-9])(?=[A-Z])/).some((part) => KEY_PART.test(part));
}

const NAME_CHARS = String.raw`[A-Za-z0-9_.\-]`;
const BARE_VALUE = String.raw`[^\s"'\\,;&<>()\[\]{}]+(?:\[redacted\])?`;

// A key word and the rest of its name, then : or =, then a quoted or a bare value. Quotes may be
// backslash-escaped (JSON inside JSON). The match starts at the key word, so a long text stays cheap.
// The start of the name is read back from the text.
const NAMED = new RegExp(
  `((?:key|token|secret|passw|pwd|pass|auth|cookie|credential|session|sid)${NAME_CHARS}{0,48})` +
    String.raw`((?:\\*["'])?\s*[:=](?![=>:])\s*)` +
    String.raw`(?:(\\*["'])([^"'\\\r\n]*)|(${BARE_VALUE}))`,
  "gi",
);
const NAME_START = new RegExp(`${NAME_CHARS}{0,64}$`);
// NAME_WITH_UNDERSCORES value: an env dump printed as a table, with only a space between them.
const ENV_SPACED = new RegExp(String.raw`\b([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)([ \t]+)(${BARE_VALUE})`, "g");

const LITERAL = /^(?:true|false|null|undefined|none|nil|yes|no|on|off|\d{1,4})$/i;
// A reference in code, such as process.env.SESSION_SECRET or order.owner, is not a value.
const CODE_REF = /^[A-Za-z_$][A-Za-z_$]*(?:\.[A-Za-z_$][\w$]*)+$/;

function looksSecret(v: string): boolean {
  if (v.length >= 20) return true;
  if (v.length >= 6 && /\d/.test(v)) return true;
  return v.length >= 8 && (/[-_.+/=~!@#$%^*:]/.test(v) || /[a-z][A-Z]/.test(v));
}

function named(text: string): string {
  return text.replace(
    NAMED,
    (m, tail: string, sep: string, quote: string | undefined, quoted: string | undefined, bare: string | undefined, at: number) => {
      const name = (NAME_START.exec(text.slice(Math.max(0, at - 64), at))?.[0] ?? "") + tail;
      if (!isKeyLike(name)) return tail + sep + (quote ?? "") + named(quoted ?? bare ?? "");
      if (quoted !== undefined) return tail + sep + quote + mask(quoted);
      const value = bare ?? "";
      if (LITERAL.test(value) || CODE_REF.test(value)) return m;
      const tight = sep.includes("=") && !/\s/.test(sep);
      return tight || looksSecret(value) ? tail + sep + mask(value) : m;
    },
  );
}

function envSpaced(text: string): string {
  return text.replace(ENV_SPACED, (m, name: string, gap: string, value: string) =>
    isKeyLike(name) && looksSecret(value) && !LITERAL.test(value) && !CODE_REF.test(value) ? name + gap + mask(value) : m,
  );
}

const PRIVATE_KEY = /(-----BEGIN [A-Z ]*PRIVATE KEY-----)[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;
const URL_PASSWORD = /\b([a-z][a-z0-9+.\-]{1,20}:\/\/[^\s/:@"'<>]{1,80}:)([^\s/@"'<>]{1,200})@/gi;
const AUTH_SCHEME = /\b(Bearer|Basic)(\s+)([A-Za-z0-9._~+/=\-]{8,})/gi;

// Credentials by their shape. Known prefixes first, then JWTs.
const TOKEN_SHAPES: RegExp[] = [
  /\beyJ[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}\.[A-Za-z0-9_\-]{8,}/g,
  /\b(?:sk|fk)-[A-Za-z0-9_\-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[a-z]-[A-Za-z0-9\-]{10,}/g,
  /\bvercel_blob_rw_[A-Za-z0-9_]{16,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
];
const LONG_HEX = /(?<![A-Za-z0-9])[0-9a-fA-F]{32,}(?![A-Za-z0-9])/g;
const LONG_BASE64 = /(?<![A-Za-z0-9+/=_\-])[A-Za-z0-9+/_\-]{40,}={0,2}(?![A-Za-z0-9+/=_\-])/g;

function shapes(text: string): string {
  let out = text;
  for (const re of TOKEN_SHAPES) out = out.replace(re, (m) => mask(m));
  out = out.replace(LONG_HEX, (m) => (isKnown(m) ? m : mask(m)));
  // Base64 has digits, upper and lower case. A long path has many slashes and is left alone.
  return out.replace(LONG_BASE64, (m) => {
    const mixed = /\d/.test(m) && /[a-z]/.test(m) && /[A-Z]/.test(m);
    return !mixed || m.split("/").length > 3 || isKnown(m) ? m : mask(m);
  });
}

// A home directory names the person who runs the worker: /Users/<name>/... or /home/<name>/... becomes
// ~/... Not inside a URL path (the character before the slash must not be a letter, digit or dot).
const HOME_PATH = /(?<![A-Za-z0-9_.\-])\/(?:Users|home)\/[^\s/"'`<>|:;,()\[\]{}]+/g;

/** Mask secrets in a text. Never throws: if a rule fails, the text is dropped. */
export function redact(text: string): string {
  try {
    let out = String(text ?? "");
    if (!out) return out;
    for (const secret of ownSecrets()) out = out.split(secret).join(MARK);
    out = out.replace(HOME_PATH, "~");
    out = out.replace(PRIVATE_KEY, (_m, begin: string) => begin + MARK);
    out = out.replace(URL_PASSWORD, (_m, head: string, password: string) => `${head}${mask(password)}@`);
    out = out.replace(AUTH_SCHEME, (m, scheme: string, gap: string, value: string) => (looksSecret(value) ? scheme + gap + mask(value) : m));
    return shapes(envSpaced(named(out)));
  } catch {
    return "[redacted: this text could not be checked]";
  }
}

/** redact() on every string inside a value. A string under a key-like property name is masked whole. */
export function redactDeep<T>(value: T): T {
  if (typeof value === "string") return redact(value) as T;
  if (Array.isArray(value)) return value.map((v) => redactDeep(v)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = typeof v === "string" && isKeyLike(k) ? mask(redact(v)) : redactDeep(v);
    return out as T;
  }
  return value;
}
