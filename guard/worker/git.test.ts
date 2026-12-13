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
