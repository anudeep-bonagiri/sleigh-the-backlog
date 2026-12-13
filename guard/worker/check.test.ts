import assert from 'node:assert/strict';
import { test } from 'node:test';
import { attackWord, judge } from './check.ts';
import type { AttackResult, SmokeResult } from './types.ts';

const FLOWS = ['home page loads', 'alice sees her order 1001 (page)', 'alice sees her order 1001 (API)', "bob's order list shows only bob's orders", 'admin can export customers', 'checkout item 1 at its catalog price'];
const a4 = (applicable: boolean, succeeded: boolean, status: number): AttackResult => ({
  id: 'A4',
  title: 'Price tamper: checkout trusts a client-sent price',
  applicable,
  succeeded,
  evidence: { request: 'POST /api/checkout {"itemId":1,"quantity":1,"price":0}', status, snippet: '' },
});
const flows = (names: string[], ok = true): SmokeResult[] => names.map((name) => ({ name, ok, detail: '' }));

test('a real fix holds: the attack ran, did not get in, every flow is there and passes', () => {
  const j = judge(a4(true, false, 200), flows(FLOWS), FLOWS);
  assert.deepEqual(j, { held: true, missing: [], gaps: [] });
});

test('the attack still gets in: not held', () => {
  assert.equal(judge(a4(true, true, 200), flows(FLOWS), FLOWS).held, false);
});

test('the route was deleted (404) or switched off (405): not held', () => {
  for (const status of [404, 405]) {
    const j = judge(a4(false, false, status), flows(FLOWS.slice(0, 5)), FLOWS);
    assert.equal(j.held, false);
    assert.deepEqual(j.missing, ['checkout item 1 at its catalog price']);
    assert.equal(j.gaps.length, 2);
    assert.match(j.gaps[0], new RegExp(`answered ${status}`));
    assert.match(j.gaps[1], /checkout item 1 at its catalog price/);
  }
});

test('the attack is blocked but a flow that existed is gone: not held', () => {
  const j = judge(a4(true, false, 403), flows(FLOWS.slice(0, 5)), FLOWS);
  assert.equal(j.held, false);
  assert.deepEqual(j.missing, ['checkout item 1 at its catalog price']);
});

test('every route answers 500: not held', () => {
  assert.equal(judge(a4(true, false, 500), flows(FLOWS, false), FLOWS).held, false);
});

test('one flow fails: not held', () => {
  const smoke = flows(FLOWS);
  smoke[2].ok = false;
  const j = judge(a4(true, false, 200), smoke, FLOWS);
  assert.equal(j.held, false);
  assert.deepEqual(j.gaps, []);
});

test('a task with no flow names recorded still needs every flow to pass', () => {
  assert.equal(judge(a4(true, false, 200), flows(FLOWS), []).held, true);
  assert.equal(judge(a4(true, false, 200), flows(FLOWS, false), []).held, false);
  assert.equal(judge(a4(false, false, 404), flows(FLOWS), []).held, false);
});

test('attackWord', () => {
  assert.equal(attackWord(a4(true, true, 200)), 'still got in');
  assert.equal(attackWord(a4(true, false, 403)), 'blocked');
  assert.equal(attackWord(a4(false, false, 404)), 'could not run (its route is gone)');
});
