import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ThreadReply } from './board.ts';
import { ownerRepliesAfterBlock, steerDecision } from './steer.ts';

const agent = (id: string, text: string): ThreadReply => ({ id, text, author: 'vercel:user:u1+reviewer', kind: 'agent', at: '' });
const person = (id: string, text: string): ThreadReply => ({ id, text, author: 'vercel:user:u1', kind: 'person', at: '' });

test('only person replies after the last block count', () => {
  const replies = [person('1', 'early note'), agent('2', 'Blocked: first question'), person('3', 'old answer'), agent('4', 'Blocked: second question'), agent('5', 'agent chatter'), person('6', 'yes')];
  assert.deepEqual(ownerRepliesAfterBlock(replies).map((r) => r.id), ['6']);
});

test('no block reply, no steering', () => {
  assert.deepEqual(steerDecision('review', [person('1', 'yes')]), { kind: 'none' });
  assert.deepEqual(steerDecision('review', [agent('1', 'Blocked: q')]), { kind: 'none' });
});

test('yes or approve on a review approves it; on a fix it is a note', () => {
  for (const word of ['yes', 'Yes.', ' approve ', 'APPROVED!']) {
    const d = steerDecision('review', [agent('1', 'Blocked: q'), person('2', word)]);
    assert.equal(d.kind, 'approve', word);
  }
  assert.equal(steerDecision('fix', [agent('1', 'Blocked: q'), person('2', 'yes')]).kind, 'note');
});

test('any other text is a note with every owner reply since the block', () => {
  const d = steerDecision('review', [agent('1', 'Blocked: q'), person('2', 'keep the export for admins'), person('3', 'yes, but check the cookie')]);
  assert.equal(d.kind, 'note');
  assert.equal(d.kind === 'note' && d.text, 'keep the export for admins\nyes, but check the cookie');
});
