import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseReplies, planIds, type PlanTask } from './board.ts';

const msg = (id: string, step: string, state: string, needs: string[] = []) => ({ id, text: `${step} task`, labels: { step, 'board.task': state }, task: { state, needs, claim: null, result: null } });

test('plan keys map to the created tasks by step label', () => {
  const plan: PlanTask[] = [
    { key: 'fix', text: 'f', labels: { step: 'fix' } },
    { key: 'review', text: 'r', labels: { step: 'review' }, needs: ['fix'] },
    { key: 'publish', text: 'p', labels: { step: 'publish' }, needs: ['review'] },
  ];
  const json = { tasks: [msg('msg_b_1', 'review', 'waiting', ['msg_a_1']), msg('msg_a_1', 'fix', 'ready'), msg('msg_c_1', 'publish', 'waiting', ['msg_b_1'])] };
  assert.deepEqual(planIds(plan, json), { fix: 'msg_a_1', review: 'msg_b_1', publish: 'msg_c_1' });
});

test('replies keep the author kind, person or agent', () => {
  const json = { replies: [
    { id: 'm2', text: 'Blocked: q', createdAt: 't1', author: { id: 'vercel:user:u+reviewer', kind: 'agent' } },
    { id: 'm3', text: 'yes', createdAt: 't2', author: { id: 'vercel:user:u', kind: 'person' } },
  ] };
  assert.deepEqual(parseReplies(json).map((r) => [r.id, r.kind]), [['m2', 'agent'], ['m3', 'person']]);
});
