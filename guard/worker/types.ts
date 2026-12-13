// Shapes shared by the worker modules. The attack and smoke shapes mirror PLAN.md 4.2
// (guard/attacks/index.ts). The web app keeps its own copy of RunEvent in web/lib/runs.ts.

export interface ProbeEvidence {
  request: string;
  status: number;
  contentType?: string;
  snippet: string;
  gotIn: boolean;
}

export interface AttackEvidence {
  request: string;
  status: number;
  snippet: string;
  contentType?: string;
  /** Every request the attack sent (same list before and after a fix). */
  probes?: ProbeEvidence[];
}

export interface AttackResult {
  id: string;
  title: string;
  succeeded: boolean;
  applicable: boolean;
  evidence: AttackEvidence;
}

export interface SmokeResult {
  name: string;
  ok: boolean;
  detail: string;
}

export interface AttackSuite {
  runAttacks(baseUrl: string): Promise<AttackResult[]>;
  runSmoke(baseUrl: string): Promise<SmokeResult[]>;
}

export interface BoardTask {
  id: string;
  text: string;
  labels: Record<string, string>;
}

export interface FixResult {
  diagnosis: string;
  change: string;
  files: string[];
  confidence: 'low' | 'medium' | 'high';
  summary: string;
  lesson: string;
}

export type Verdict = 'PASS' | 'FAIL' | 'BLOCKED';

export interface ReviewResult {
  verdict: Verdict;
  gaps: string[];
  text: string;
}

export type RunEventKind =
  | 'intake'
  | 'scan'
  | 'fix_queued'
  | 'fix_round'
  | 'review'
  | 'reattack'
  | 'pr'
  | 'blocked'
  | 'done';

export interface RunEvent {
  run: string;
  seq: number;
  at: string; // ISO time
  kind: RunEventKind;
  attack?: string;
  round?: number;
  data: Record<string, unknown>;
}
