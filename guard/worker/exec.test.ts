import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exec } from './exec.ts';

test('a timeout returns even when a grandchild keeps stdout open', async () => {
  // Like the vercel CLI: a wrapper whose child outlives it. Before the process-group kill this hung.
  const t = Date.now();
  const r = await exec('sh', ['-c', 'sleep 30 & sleep 30'], { timeoutMs: 500 });
  assert.equal(r.code, -1);
  assert.ok(Date.now() - t < 5000, `took ${Date.now() - t} ms`);
});

test('a normal run returns its output', async () => {
  const r = await exec('sh', ['-c', 'echo hi'], { timeoutMs: 5000 });
  assert.equal(r.code, 0);
  assert.equal(r.stdout, 'hi\n');
});
