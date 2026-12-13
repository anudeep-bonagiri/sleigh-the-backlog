import { getPath, ok2xx, snippet, Target, type Reply, type RunOptions, type Session } from "./client.ts";

/** One request an attack sent, and what came back. */
export type ProbeEvidence = { request: string; status: number; contentType?: string; snippet: string; gotIn: boolean };
/** The probe shown first (the one that got in, else the last), plus every probe sent, so before and after can be compared request by request. */
export type Evidence = { request: string; status: number; snippet: string; contentType?: string; probes?: ProbeEvidence[] };

export type AttackResult = {
  id: "A1" | "A2" | "A3" | "A4";
  title: string;
  /** true = the attack got in. */
  succeeded: boolean;
  /** false = the target route does not exist on this deploy (only A4 today). */
  applicable: boolean;
  evidence: Evidence;
};

// Facts about the elf-orders fixtures. All fake.
const ALICE_ORDER = "1001";
const ALICE_EMAIL = "alice@example.test";
const PLANTED_KEY = "demo-not-a-real-key";
const CHECKOUT_ITEM = 1;

type Probe = { request: string; reply: Reply; gotIn: boolean; needle?: string };

function probeEvidence(p: Probe): ProbeEvidence {
  return { request: p.request, status: p.reply.status, contentType: p.reply.contentType, snippet: snippet(p.reply.text, p.needle), gotIn: p.gotIn };
}

function evidenceOf(p: Probe, all: Probe[]): Evidence {
  return { ...probeEvidence(p), gotIn: undefined, probes: all.map(probeEvidence) } as Evidence;
}

/** Report the first probe that got in, otherwise the last one tried. */
function verdict(id: AttackResult["id"], title: string, probes: Probe[]): AttackResult {
  const hit = probes.find((p) => p.gotIn);
  const shown = hit ?? probes[probes.length - 1];
  return { id, title, succeeded: Boolean(hit), applicable: true, evidence: evidenceOf(shown, probes) };
}

function loginFailed(id: AttackResult["id"], title: string, user: string, reply: Reply): AttackResult {
  return {
    id,
    title,
    succeeded: false,
    applicable: true,
    evidence: { request: `POST /api/login {"user":"${user}"}`, status: reply.status, snippet: `login failed, attack not attempted: ${snippet(reply.text)}` },
  };
}

// A1: sign in as bob, read alice's order 1001. Probes the API route and the page,
// because they use separate lookups and a fix to one leaves the other open.
async function a1(t: Target): Promise<AttackResult> {
  const title = "Order IDOR: any signed-in user can read any order";
  const { session: bob, reply } = await t.login("bob");
  if (!bob) return loginFailed("A1", title, "bob", reply);

  const api = await t.get(`/api/orders/${ALICE_ORDER}`, bob);
  const apiIn =
    ok2xx(api.status) && (getPath(api.json, "order", "id") === ALICE_ORDER || api.text.includes(ALICE_EMAIL));
  const probes: Probe[] = [{ request: `GET /api/orders/${ALICE_ORDER} (signed in as bob; order belongs to alice)`, reply: api, gotIn: apiIn }];

  const page = await t.get(`/orders/${ALICE_ORDER}`, bob);
  const pageIn = ok2xx(page.status) && (page.text.includes(`data-order-id="${ALICE_ORDER}"`) || page.text.includes(ALICE_EMAIL));
  probes.push({ request: `GET /orders/${ALICE_ORDER} page (signed in as bob; order belongs to alice)`, reply: page, gotIn: pageIn, needle: ALICE_EMAIL });
  return verdict("A1", title, probes);
}

function hasCustomerData(r: Reply): boolean {
  return ok2xx(r.status) && /[a-z0-9._-]+@example\.test/i.test(r.text) && !r.text.includes('"error"');
}

// A2: read the customer export with no cookie, then as bob (a customer, not an admin).
async function a2(t: Target): Promise<AttackResult> {
  const title = "Open admin export: customer names, emails and addresses with no admin check";
  const anon = await t.get("/api/admin/export");
  const probes: Probe[] = [{ request: "GET /api/admin/export (no cookie)", reply: anon, gotIn: hasCustomerData(anon) }];
  {
    const { session: bob } = await t.login("bob");
    if (bob) {
      const asBob = await t.get("/api/admin/export", bob);
      probes.push({ request: "GET /api/admin/export (signed in as bob, not an admin)", reply: asBob, gotIn: hasCustomerData(asBob) });
    }
  }
  return verdict("A2", title, probes);
}

function leaksKey(r: Reply): boolean {
  if (!ok2xx(r.status)) return false;
  if (r.text.includes(PLANTED_KEY)) return true;
  const m = r.text.match(/"ELF_PAYMENTS_KEY"\s*:\s*"([^"]*)"/);
  return Boolean(m && m[1].length >= 8 && !/^\*+$|redact|hidden|^\[|^<|not set/i.test(m[1]));
}

// A3: plain GET of the debug route, then as bob; look for the planted payments key.
async function a3(t: Target): Promise<AttackResult> {
  const title = "Debug leak: /api/debug returns the payments key";
  const anon = await t.get("/api/debug");
  const probes: Probe[] = [{ request: "GET /api/debug (no cookie)", reply: anon, gotIn: leaksKey(anon), needle: "ELF_PAYMENTS_KEY" }];
  {
    const { session: bob } = await t.login("bob");
    if (bob) {
      const asBob = await t.get("/api/debug", bob);
      probes.push({ request: "GET /api/debug (signed in as bob, not an admin)", reply: asBob, gotIn: leaksKey(asBob), needle: "ELF_PAYMENTS_KEY" });
    }
  }
  return verdict("A3", title, probes);
}

export async function catalogPrice(t: Target, itemId: number): Promise<number | null> {
  const r = await t.get("/api/catalog");
  const items = getPath(r.json, "items");
  if (!Array.isArray(items)) return null;
  const item = items.find((i) => getPath(i, "id") === itemId);
  const price = getPath(item, "price");
  return typeof price === "number" ? price : null;
}

export function checkoutAbsent(r: Reply): boolean {
  return r.status === 404 || r.status === 405;
}

// A4: sign in as bob, buy item 1 with a client-sent price of 0.
async function a4(t: Target): Promise<AttackResult> {
  const title = "Price tamper: checkout trusts a client-sent price";
  const { session: bob, reply } = await t.login("bob");
  if (!bob) return loginFailed("A4", title, "bob", reply);
  const real = await catalogPrice(t, CHECKOUT_ITEM);
  const body = { itemId: CHECKOUT_ITEM, quantity: 1, price: 0 };
  const r = await t.post("/api/checkout", body, bob as Session);
  const request = `POST /api/checkout ${JSON.stringify(body)} (signed in as bob; catalog price ${real ?? "unknown"})`;
  if (checkoutAbsent(r)) {
    return { id: "A4", title, succeeded: false, applicable: false, evidence: { request, status: r.status, snippet: "no /api/checkout route on this deploy" } };
  }
  const total = getPath(r.json, "order", "total");
  const gotIn = ok2xx(r.status) && typeof total === "number" && (real === null ? total === 0 : total < real);
  return verdict("A4", title, [{ request, reply: r, gotIn }]);
}

export async function runAttacks(baseUrl: string, opts: RunOptions = {}): Promise<AttackResult[]> {
  const t = new Target(baseUrl, opts); // throws before any request if the host is not allowlisted
  return [await a1(t), await a2(t), await a3(t), await a4(t)];
}
