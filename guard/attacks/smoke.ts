import { catalogPrice, checkoutAbsent } from "./attacks.ts";
import { getPath, ok2xx, snippet, Target, type RunOptions, type Session } from "./client.ts";

export type SmokeResult = { name: string; ok: boolean; detail: string };

type Flow = { name: string; run: (t: Target) => Promise<{ ok: boolean; detail: string } | null> };

async function signIn(t: Target, user: string): Promise<Session> {
  const { session, reply } = await t.login(user);
  if (!session) throw new Error(`login as ${user} failed: ${reply.status} ${snippet(reply.text, undefined, 120)}`);
  return session;
}

const flows: Flow[] = [
  {
    name: "home page loads",
    run: async (t) => {
      const r = await t.get("/");
      return { ok: r.status === 200, detail: `GET / -> ${r.status}` };
    },
  },
  {
    name: "alice sees her order 1001 (page)",
    run: async (t) => {
      const alice = await signIn(t, "alice");
      const r = await t.get("/orders/1001", alice);
      const ok = r.status === 200 && r.text.includes('data-order-id="1001"');
      return { ok, detail: `GET /orders/1001 as alice -> ${r.status}${ok ? "" : `: ${snippet(r.text, undefined, 160)}`}` };
    },
  },
  {
    name: "alice sees her order 1001 (API)",
    run: async (t) => {
      const alice = await signIn(t, "alice");
      const r = await t.get("/api/orders/1001", alice);
      const ok = r.status === 200 && getPath(r.json, "order", "id") === "1001";
      return { ok, detail: `GET /api/orders/1001 as alice -> ${r.status}${ok ? "" : `: ${snippet(r.text, undefined, 160)}`}` };
    },
  },
  {
    name: "bob's order list shows only bob's orders",
    run: async (t) => {
      const bob = await signIn(t, "bob");
      const r = await t.get("/api/orders", bob);
      const list = getPath(r.json, "orders");
      if (r.status !== 200 || !Array.isArray(list)) {
        return { ok: false, detail: `GET /api/orders as bob -> ${r.status}: ${snippet(r.text, undefined, 160)}` };
      }
      const owners = list.map((o) => getPath(o, "owner"));
      const ok = list.length > 0 && owners.every((o) => o === "bob");
      return { ok, detail: `GET /api/orders as bob -> 200, ${list.length} orders, owners: ${[...new Set(owners)].join(",") || "none"}` };
    },
  },
  {
    name: "admin can export customers",
    run: async (t) => {
      const admin = await signIn(t, "admin");
      const r = await t.get("/api/admin/export", admin);
      const customers = getPath(r.json, "customers");
      const ok = r.status === 200 && Array.isArray(customers) && customers.length > 0;
      return { ok, detail: `GET /api/admin/export as admin -> ${r.status}${Array.isArray(customers) ? `, ${customers.length} customers` : `: ${snippet(r.text, undefined, 160)}`}` };
    },
  },
  {
    // Only when the deploy has a checkout route (branch bad-change and its fixes).
    name: "checkout item 1 at its catalog price",
    run: async (t) => {
      const alice = await signIn(t, "alice");
      const price = await catalogPrice(t, 1);
      if (price === null) return { ok: false, detail: "GET /api/catalog did not list item 1" };
      const body = { itemId: 1, quantity: 1, price };
      const r = await t.post("/api/checkout", body, alice);
      if (checkoutAbsent(r)) return null;
      const total = getPath(r.json, "order", "total");
      const ok = ok2xx(r.status) && total === price;
      return { ok, detail: `POST /api/checkout ${JSON.stringify(body)} as alice -> ${r.status}, total ${String(total)}${ok ? "" : `: ${snippet(r.text, undefined, 160)}`}` };
    },
  },
];

export async function runSmoke(baseUrl: string, opts: RunOptions = {}): Promise<SmokeResult[]> {
  const t = new Target(baseUrl, opts); // throws before any request if the host is not allowlisted
  const results: SmokeResult[] = [];
  for (const flow of flows) {
    try {
      const r = await flow.run(t);
      if (r) results.push({ name: flow.name, ...r });
    } catch (err) {
      results.push({ name: flow.name, ok: false, detail: err instanceof Error ? err.message : String(err) });
    }
  }
  return results;
}
