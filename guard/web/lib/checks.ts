// The checks the scanner runs, with the metadata a scanner rule carries: a plain title for people who do
// not read HTTP, a severity and a CWE. One table, read by the run pages and the home page proof.
export type Severity = 'Critical' | 'High' | 'Medium' | 'Low';

export interface CheckMeta {
  id: string;
  title: string; // what an attacker could do, in plain words
  severity: Severity;
  cwe: string;
  cweName: string;
}

export const CHECKS: Record<string, CheckMeta> = {
  A1: {
    id: 'A1',
    title: "Any signed-in user could read anyone's order, with their name, email and address.",
    severity: 'High',
    cwe: 'CWE-639',
    cweName: 'Authorization bypass through user-controlled key',
  },
  A2: {
    id: 'A2',
    title: "Anyone could download every customer's name, email and address.",
    severity: 'High',
    cwe: 'CWE-862',
    cweName: 'Missing authorization',
  },
  A3: {
    id: 'A3',
    title: 'Anyone could open /api/debug and read the payments key.',
    severity: 'Critical',
    cwe: 'CWE-215',
    cweName: 'Insertion of sensitive information into debugging code',
  },
  A4: {
    id: 'A4',
    title: 'Checkout trusted the price the browser sent.',
    severity: 'Medium',
    cwe: 'CWE-602',
    cweName: 'Client-side enforcement of server-side security',
  },
};

export const checkMeta = (id?: string): CheckMeta | undefined => (id ? CHECKS[id] : undefined);
export const plainTitle = (id: string | undefined, fallback: string): string => checkMeta(id)?.title ?? fallback;
