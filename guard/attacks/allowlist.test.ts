import assert from "node:assert/strict";
import { test } from "node:test";
import { assertAllowedUrl } from "./allowlist.ts";

test("allows local, sandbox and elf-orders hosts", () => {
  for (const u of [
    "http://localhost:3000",
    "http://127.0.0.1:3311/",
    "http://[::1]:3000",
    "https://sb-abc123.vercel.run",
    "https://abc-3000.us-east-1.vercel.run/",
    "https://elf-orders.vercel.app",
    "https://elf-orders-git-bad-change-team.vercel.app",
  ]) {
    assert.doesNotThrow(() => assertAllowedUrl(u), u);
  }
});

test("refuses everything else", () => {
  for (const u of [
    "https://example.com",
    "https://vercel.run",
    "https://other-app.vercel.app",
    "https://elf-orders.vercel.app.evil.com",
    "https://elf-orders.evil.vercel.app",
    "https://evil.com/?x=.vercel.run",
    "http://user:pass@localhost:3000",
    "file:///etc/passwd",
    "ftp://localhost",
    "not a url",
    "http://10.0.0.1",
    "http://localhost.evil.com",
  ]) {
    assert.throws(() => assertAllowedUrl(u), u);
  }
});
