// Owner steering: what a person's replies on a blocked fix or review task ask for. Plain code with no
// I/O, so it can be tested on its own. A reply is data from the Board: it can approve a review (the
// publish step then opens a draft PR, merging stays on GitHub) or become a quoted note to the fixer.
// It never changes the fixer's tools, its limits or what the worker runs.
import type { ThreadReply } from './board.ts';

/** Every block the worker makes is preceded by a reply that starts with this, from the blocking role. */
export const BLOCK_MARK = 'Blocked:';

export type Steer =
  | { kind: 'none' }
  | { kind: 'approve'; quote: string; by: string }
  | { kind: 'note'; text: string; by: string };

/** Replies by a person (not one of the agent profiles) after the worker's last block in the thread. */
export function ownerRepliesAfterBlock(replies: ThreadReply[]): ThreadReply[] {
  let mark = -1;
  replies.forEach((r, i) => {
    if (r.kind === 'agent' && r.text.trimStart().startsWith(BLOCK_MARK)) mark = i;
  });
  if (mark < 0) return [];
  return replies.slice(mark + 1).filter((r) => r.kind === 'person' && r.text.trim());
}

// The whole reply, so "yes, but keep the export" is a note, not an approval.
const APPROVE = /^\s*(yes|approve|approved)[\s.!]*$/i;

// "yes" or "approve" on a blocked review approves it. Any other text, on a blocked fix or review, is a
// note for the next try. Several replies after one block are read together, newest last.
export function steerDecision(step: string, replies: ThreadReply[]): Steer {
  const mine = ownerRepliesAfterBlock(replies);
  if (!mine.length) return { kind: 'none' };
  const latest = mine[mine.length - 1];
  if (step === 'review' && APPROVE.test(latest.text)) return { kind: 'approve', quote: latest.text.trim().slice(0, 200), by: latest.author };
  return { kind: 'note', text: mine.map((r) => r.text.trim()).join('\n').slice(0, 2000), by: latest.author };
}
