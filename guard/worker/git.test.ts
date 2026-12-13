import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guardPrsByAttack } from './git.ts';

test('finds the open factory PR for each attack by its title', () => {
  const found = guardPrsByAttack([
    { number: 14, title: '[guard] A2: Require an admin session on the export', url: 'https://github.com/o/elf-orders/pull/14', isDraft: true },
    { number: 12, title: '[guard] A1: Check the order owner', url: 'https://github.com/o/elf-orders/pull/12', isDraft: true },
    { number: 9, title: '[guard] A1: Older fix for the same hole', url: 'https://github.com/o/elf-orders/pull/9', isDraft: false },
    { number: 7, title: 'Add checkout', url: 'https://github.com/o/elf-orders/pull/7', isDraft: false },
    { number: 6, title: 'Notes on [guard] A3: not a factory PR', url: 'https://github.com/o/elf-orders/pull/6', isDraft: true },
  ]);
  assert.deepEqual([...found.keys()].sort(), ['A1', 'A2']);
  assert.deepEqual(found.get('A1'), { number: 12, url: 'https://github.com/o/elf-orders/pull/12', draft: true });
  assert.equal(found.get('A2')?.number, 14);
  assert.equal(found.has('A3'), false);
});

test('no rows, no matches', () => {
  assert.equal(guardPrsByAttack([]).size, 0);
  assert.equal(guardPrsByAttack([{ number: 1 }, { title: '[guard] no colon after the id' }]).size, 0);
});

test('picks the newest READY deployment of the branch', async () => {
  const { pickPreview } = await import('./git.ts');
  const deps = [
    { url: 'elf-new.vercel.app', readyState: 'BUILDING', created: 30, meta: { githubCommitRef: 'guard/r1-a1' } },
    { url: 'elf-ready.vercel.app', readyState: 'READY', created: 20, meta: { githubCommitRef: 'guard/r1-a1' } },
    { url: 'elf-old.vercel.app', readyState: 'READY', created: 10, meta: { githubCommitRef: 'guard/r1-a1' } },
    { url: 'elf-other.vercel.app', readyState: 'READY', created: 40, meta: { githubCommitRef: 'guard/r1-a2' } },
    { url: 'elf-main.vercel.app', state: 'READY', created: 50, meta: { githubCommitRef: 'main' } },
  ];
  assert.deepEqual(pickPreview(deps, 'guard/r1-a1'), { url: 'https://elf-ready.vercel.app', state: 'READY' });
  assert.deepEqual(pickPreview(deps.slice(0, 1), 'guard/r1-a1'), { url: null, state: 'BUILDING' });
  assert.deepEqual(pickPreview(deps, 'guard/none'), { url: null, state: 'none' });
});
