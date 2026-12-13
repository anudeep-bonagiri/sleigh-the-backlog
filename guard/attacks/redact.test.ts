import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { runAttacks } from "./attacks.ts";
import { snippet } from "./client.ts";
import { addSecret, allowLiteral, isKeyLike, mask, redact, redactDeep } from "./redact.ts";

const DEMO = '{"env":{"ELF_PAYMENTS_KEY":"demo-not-a-real-key"}}';
const JWT = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIiwibmFtZSI6ImJvYiJ9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJVadQssw5c";

test("the demo leak still reads as a leak", () => {
  assert.equal(redact(DEMO), '{"env":{"ELF_PAYMENTS_KEY":"demo[redacted]"}}');
  assert.equal(redact("ELF_PAYMENTS_KEY=demo-not-a-real-key"), "ELF_PAYMENTS_KEY=demo[redacted]");
  assert.equal(redact("ELF_PAYMENTS_KEY: demo-not-a-real-key"), "ELF_PAYMENTS_KEY: demo[redacted]");
  assert.equal(redact("ELF_PAYMENTS_KEY demo-not-a-real-key"), "ELF_PAYMENTS_KEY demo[redacted]");
});

test("values after key-like names keep 4 characters, any case, any separator", () => {
  const cases: [string, string][] = [
    ['{"apiKey":"abcd1234efgh5678"}', '{"apiKey":"abcd[redacted]"}'],
    ['{"client_secret": "s3cr3t-value-here"}', '{"client_secret": "s3cr[redacted]"}'],
    ["{'AuthToken': 'tok_live_998877'}", "{'AuthToken': 'tok_[redacted]'}"],
    ["x-api-key: 9f8e7d6c5b4a", "x-api-key: 9f8e[redacted]"],
    ["API_TOKEN: abcd1234efgh", "API_TOKEN: abcd[redacted]"],
    ["SESSION_SECRET = correct-horse-battery", "SESSION_SECRET = corr[redacted]"],
    ["https://shop.test/cb?access_token=abcdef123456&next=/home", "https://shop.test/cb?access_token=abcd[redacted]&next=/home"],
    ["password: Tr0ub4dor&3", "password: Tr0u[redacted]&3"],
    ['{"token":12345678}', '{"token":1234[redacted]}'],
  ];
  for (const [input, want] of cases) assert.equal(redact(input), want, input);
});

test("a short value keeps nothing", () => {
  assert.equal(redact("DB_PASSWORD=hunter2"), "DB_PASSWORD=[redacted]");
  assert.equal(redact('{"password":"abc"}'), '{"password":"[redacted]"}');
  assert.equal(redact("pwd=x1"), "pwd=[redacted]");
  assert.equal(mask("1234567"), "[redacted]");
  assert.equal(mask("12345678"), "1234[redacted]");
});

test("headers and cookies", () => {
  assert.equal(redact("Authorization: Bearer abcdefghijklmnop123456"), "Authorization: Bearer abcd[redacted]");
  assert.equal(redact("authorization: Basic dXNlcjpwYXNzd29yZA=="), "authorization: Basic dXNl[redacted]");
  assert.equal(redact("Cookie: session=s%3Aabc123def456; theme=dark"), "Cookie: sess[redacted]; theme=dark");
  assert.equal(redact(`Set-Cookie: session=${JWT}; Path=/; HttpOnly`), "Set-Cookie: sess[redacted]; Path=/; HttpOnly");
  assert.equal(redact("session=abc123def456ghi; other=1"), "session=abc1[redacted]; other=1");
});

test("credentials by shape, with no name next to them", () => {
  const cases: [string, string][] = [
    ["key sk-proj-abcdefghijklmnopqrstuvwx used", "key sk-p[redacted] used"],
    ["fk-" + "0123456789abcdefghijklmn", "fk-0[redacted]"],
    ["pushed with ghp_" + "abcdefghijklmnopqrstuvwxyz0123456789", "pushed with ghp_[redacted]"],
    ["github_pat_11ABCDEFG0abcdefghijkl_mnopqrstuvwxyz", "gith[redacted]"],
    ["xoxb-123456789012-abcdefghijkl", "xoxb[redacted]"],
    [`jwt ${JWT} end`, "jwt eyJh[redacted] end"],
    ["sha 6baba0c4ebdcd7ce9a6d83bdd50cfce707c968df seen", "sha 6bab[redacted] seen"],
    ["blob q7Zx2Lm9Kp4Vt8Rw1Ny6Bc3Df5Gh0Js2Ua7Ie9Oo4Qq== end", "blob q7Zx[redacted] end"],
    ["postgres://shop:s3cretpassw0rd@db.internal:5432/shop", "postgres://shop:s3cr[redacted]@db.internal:5432/shop"],
    ["remote: https://x-access-token:gho_abcdefghijklmnopqrstuvwx@github.com/o/r.git", "remote: https://x-access-token:gho_[redacted]@github.com/o/r.git"],
  ];
  for (const [input, want] of cases) assert.equal(redact(input), want, input);
  const pem = "-----BEGIN RSA PRIVATE KEY-----\nMIIEow\nabc\n-----END RSA PRIVATE KEY-----\nafter";
  assert.equal(redact(pem), "-----BEGIN RSA PRIVATE KEY-----[redacted]\nafter");
});

test("our own secrets go by exact value", () => {
  process.env.CRON_SECRET = "plainwordsecret";
  addSecret("another plain looking value");
  try {
    assert.equal(redact("cron said plainwordsecret, gh said another plain looking value."), "cron said [redacted], gh said [redacted].");
  } finally {
    delete process.env.CRON_SECRET;
  }
});

test("text with nothing secret comes back unchanged", () => {
  const sha = "3c3d638f0a1b2c3d4e5f60718293a4b5c6d7e8f9";
  allowLiteral(sha, "https://github.com/Owner/elf-orders/pull/12");
  for (const plain of [
    '{"order":{"id":"1001","owner":"alice","email":"alice@example.test","total":30}}',
    '{"customers":[{"name":"Alice","email":"alice@example.test"},{"name":"Bob","email":"bob@example.test"}]}',
    '{"error":"forbidden"}',
    "GET /api/debug (no cookie): status 200, application/json, got in: yes",
    "GET /api/admin/export (signed in as bob, not an admin)",
    "Fix A3: Debug leak: /api/debug returns the payments key\n\nrun=r20261213-1956-e0ln attack=A3 ref=main",
    "Original issue: A3 Debug leak: /api/debug returns the payments key\n\nNumbered checks:",
    "Verdict: PASS\n- PASS The attack no longer gets in: expected no key in the body; observed 403\nRecommendation: merge",
    "The export route has no auth: anyone can read it. Missing token: the route never checks one.",
    "if (token === expected) return ok; const secret = process.env.SESSION_SECRET;",
    "Author: Jane Doe <jane@example.test>",
    "FACTORY_API_KEY is missing. Add it to guard/.env.local (from app.factory.ai/settings/api-keys).",
    "AUTH_REQUIRED=true TOKEN_TTL=3600",
    '{"ELF_PAYMENTS_KEY":"[hidden]"} {"ELF_PAYMENTS_KEY":"***"} {"apiKey":null}',
    `Proposed commit ${sha} on guard/r20261213-1956-e0ln-a1. Commit 3c3d638.`,
    "Draft PR https://github.com/Owner/elf-orders/pull/12",
    "Preview https://elf-orders-git-guard-r20261213-1956-e0ln-a1-anudeep-bonagiris-projects.vercel.app",
    "~/dev/sleigh/guard/.worktrees/r20261213-1956-e0ln-a1/app/api/orders/[id]/route.ts",
    "msg_01JF3KQ8ZV7W2X9Y4B6C8D0EFG_1",
    "POST /api/checkout {\"itemId\":1,\"quantity\":1,\"price\":0} (signed in as bob; catalog price 9)",
  ]) {
    assert.equal(redact(plain), plain);
  }
});

test("running it twice changes nothing more", () => {
  for (const s of [
    DEMO,
    JSON.stringify({ snippet: DEMO }),
    "ELF_PAYMENTS_KEY=demo-not-a-real-key",
    "ELF_PAYMENTS_KEY demo-not-a-real-key",
    "Authorization: Bearer abcdefghijklmnop123456",
    "Cookie: session=s%3Aabc123def456; theme=dark",
    "postgres://shop:s3cretpassw0rd@db.internal:5432/shop",
    "DB_PASSWORD=hunter2 and pwd: x1y2z3 and sk-proj-abcdefghijklmnopqrstuvwx",
    `jwt ${JWT}`,
  ]) {
    const once = redact(s);
    assert.equal(redact(once), once, s);
  }
});

test("JSON text is still JSON after redaction", () => {
  const result = { id: "A3", succeeded: true, applicable: true, evidence: { request: "GET /api/debug (no cookie)", status: 200, snippet: DEMO, probes: [{ request: "GET /api/debug (no cookie)", status: 200, snippet: DEMO, gotIn: true }] } };
  const line = redact(JSON.stringify(result));
  assert.doesNotMatch(line, /not-a-real-key/);
  assert.deepEqual(JSON.parse(line), redactDeep(result));
  assert.equal(JSON.parse(line).evidence.snippet, '{"env":{"ELF_PAYMENTS_KEY":"demo[redacted]"}}');
});

test("redactDeep keeps the shape and masks strings under key-like names", () => {
  const out = redactDeep({ succeeded: true, status: 200, list: [DEMO, 3, null], password: "plainwords", nested: { apiKey: "[hidden]", note: "ok" } });
  assert.deepEqual(out, {
    succeeded: true,
    status: 200,
    list: ['{"env":{"ELF_PAYMENTS_KEY":"demo[redacted]"}}', 3, null],
    password: "plai[redacted]",
    nested: { apiKey: "[hidden]", note: "ok" },
  });
});

test("key-like names", () => {
  for (const yes of ["ELF_PAYMENTS_KEY", "apiKey", "x-api-key", "apikey", "client_secret", "AUTH_TOKEN", "Authorization", "password", "DB_PASS", "Set-Cookie", "oauth", "sessionId"]) {
    assert.equal(isKeyLike(yes), true, yes);
  }
  for (const no of ["author", "authority", "keyboard", "tokenizer", "secretary", "passed", "inside", "attack", "monkeys"]) {
    assert.equal(isKeyLike(no), false, no);
  }
});

test("a snippet is redacted before it is cut", () => {
  assert.equal(snippet(DEMO), '{"env":{"ELF_PAYMENTS_KEY":"demo[redacted]"}}');
  // The value starts 5 characters before the 300 character cut.
  const long = `${"a ".repeat(140)}API_TOKEN=abcd1234efgh5678ijkl`;
  const cut = snippet(long);
  assert.doesNotMatch(cut, /1234/);
  const page = `<!DOCTYPE html><html><body><script>var k = "x";</script><table><tr><td>ELF_PAYMENTS_KEY</td><td>demo-not-a-real-key</td></tr></table></body></html>`;
  assert.equal(snippet(page, "ELF_PAYMENTS_KEY"), "ELF_PAYMENTS_KEY demo[redacted]");
});

test("a long text with no secrets is quick", () => {
  const big = `${"lorem ipsum dolor sit amet ".repeat(20_000)}${"x".repeat(200_000)}`;
  const t0 = Date.now();
  assert.equal(redact(big), big);
  assert.ok(Date.now() - t0 < 2000, `took ${Date.now() - t0} ms`);
});

// The A3 verdict is decided on the raw response. The evidence that leaves the suite is masked.
test("A3 is detected on the raw response and its evidence is masked", async () => {
  const server = createServer((req, res) => {
    const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    if (req.method === "POST" && req.url === "/api/login") return send(200, { ok: true }, { "set-cookie": "session=bob.c2lnbmF0dXJl; Path=/; HttpOnly" });
    if (req.url === "/api/debug") return send(200, { env: { ELF_PAYMENTS_KEY: "demo-not-a-real-key", NODE_ENV: "production" } });
    return send(404, { error: "not found" });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address() as AddressInfo;
    const a3 = (await runAttacks(`http://127.0.0.1:${port}`)).find((a) => a.id === "A3");
    assert.ok(a3);
    assert.equal(a3.succeeded, true);
    assert.equal(a3.evidence.probes?.every((p) => p.gotIn), true);
    const text = JSON.stringify(a3);
    assert.match(text, /ELF_PAYMENTS_KEY\\":\\"demo\[redacted\]/);
    assert.doesNotMatch(text, /not-a-real-key/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("home directories become ~, in text and in records", () => {
  assert.equal(redact("ELF_REPO_DIR /Users/someone/dev/sleigh-the-backlog/elf-orders is not a git checkout"), "ELF_REPO_DIR ~/dev/sleigh-the-backlog/elf-orders is not a git checkout");
  assert.equal(redact("cwd=/home/ci-user/work/app"), "cwd=~/work/app");
  assert.equal(redact('{"dir":"/Users/someone"}'), '{"dir":"~"}');
  assert.equal(redact("worktree /Users/a.b-c/x and /home/d/y"), "worktree ~/x and ~/y");
  // A long worktree path is shortened, never masked.
  assert.equal(redact("/Users/op/dev/sleigh/guard/.worktrees/r20261213-1956-e0ln-a1/app/api/orders/[id]/route.ts"), "~/dev/sleigh/guard/.worktrees/r20261213-1956-e0ln-a1/app/api/orders/[id]/route.ts");
  assert.deepEqual(redactDeep({ reason: "cannot start: /Users/someone/.worktrees/r1-a1" }), { reason: "cannot start: ~/.worktrees/r1-a1" });
  // A URL path is left as it is.
  assert.equal(redact("https://example.com/Users/someone/profile"), "https://example.com/Users/someone/profile");
  assert.equal(redact("/usr/local/bin and /var/home/x"), "/usr/local/bin and /var/home/x");
});
