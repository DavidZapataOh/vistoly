import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CeacPagePayload } from "@/lib/ds160/ceac-pages";
import { asAdminClient, createMemoryAdmin } from "../helpers/memory-admin";
import { seedPersonalConsent } from "../helpers/personal-consent";
import { fillForm } from "../simulation/form";
import { simulateTraveler } from "../simulation/traveler";

vi.mock("server-only", () => ({}));
const translateTexts = vi.fn(async (texts: string[]) => ({ english: texts, problem: null }));
vi.mock("@/lib/ds160/translate", async (original) => ({ ...(await original<object>()), translateTexts: (texts: string[]) => translateTexts(texts) }));
const memoryRef: { current: ReturnType<typeof createMemoryAdmin> | null } = { current: null };
const USER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { getClaims: async () => ({ data: { claims: { sub: USER, email: "ana@example.com" } }, error: null }) } }),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => asAdminClient(memoryRef.current!) }));

const FIRST = Number(process.env.SIMULATED_FIRST ?? 1);
const COUNT = Number(process.env.SIMULATED_SERVER ?? 25);

describe("simulated travelers through the server", () => {
  beforeEach(() => {
    process.env.VAULT_MASTER_KEY_ENV = randomBytes(32).toString("base64");
    delete process.env.KMS_KEY_ID;
  });

  it(
    "saves, reviews, unlocks with the payment and delivers a guide the form accepts",
    async () => {
      const { GET: hubRoute } = await import("@/app/api/expediente/route");
      const { PUT: save } = await import("@/app/api/expediente/[travelerId]/answers/route");
      const { POST: review } = await import("@/app/api/expediente/[travelerId]/review/route");
      const { GET: guide } = await import("@/app/api/ds160/route");
      const { POST: translate } = await import("@/app/api/ds160/[travelerId]/translate/route");
      const { GET: pdf } = await import("@/app/api/ds160/[travelerId]/pdf/route");
      const problems: string[] = [];
      for (let seed = FIRST; seed < FIRST + COUNT; seed += 1) {
        const { answers } = simulateTraveler(seed);
        const memory = createMemoryAdmin({ profiles: [{ id: USER, email: "ana@example.com" }] });
        memoryRef.current = memory;
        seedPersonalConsent(memory, USER);
        const { activeTravelerId: travelerId } = (await (await hubRoute(new Request("http://localhost/api/expediente"))).json()) as { activeTravelerId: string };
        const params = { params: Promise.resolve({ travelerId }) };
        // The answers arrive in pieces, like the screens send them.
        const entries = Object.entries(answers);
        for (let from = 0; from < entries.length; from += 40) {
          const response = await save(
            new Request("http://localhost/answers", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers: Object.fromEntries(entries.slice(from, from + 40)) }) }),
            params,
          );
          if (response.status !== 200) problems.push(`${seed} save ${response.status} ${await response.text()}`);
        }
        const reviewed = (await (await review(new Request("http://localhost/review", { method: "POST" }), params)).json()) as { missing?: Array<{ id: string }>; flags?: Array<{ severity: string; ruleId: string }> };
        for (const item of reviewed.missing ?? []) problems.push(`${seed} missing ${item.id}`);
        for (const flag of reviewed.flags ?? []) if (flag.severity === "roja" && !flag.ruleId.startsWith("passport_expires")) problems.push(`${seed} flag ${JSON.stringify(flag)}`);
        const url = `http://localhost/api/ds160?travelerId=${travelerId}`;
        const locked = (await (await guide(new Request(url))).json()) as { unlocked: boolean; pages?: unknown };
        if (locked.unlocked || locked.pages) problems.push(`${seed} open before paying`);

        const application = memory.tables.applications.find((row) => row.traveler_id === travelerId)!;
        application.status = "pagado";
        memory.tables.orders.push({ id: crypto.randomUUID(), group_id: application.group_id, kind: "ds160", amount_cop: 199000, people_count: 1, reference: `vis_simulated_${seed}`, status: "pagado", created_at: new Date().toISOString() });
        memory.tables.coherence_flags.forEach((flag) => (flag.resolved_at = new Date().toISOString()));
        const translated = await translate(new Request("http://localhost/translate", { method: "POST" }), params);
        if (translated.status !== 200) problems.push(`${seed} translate ${translated.status}`);
        const open = (await (await guide(new Request(url))).json()) as { unlocked: boolean; pages: CeacPagePayload[] };
        if (!open.unlocked) problems.push(`${seed} closed after paying`);
        else for (const problem of fillForm(open.pages, answers)) problems.push(`${seed} form ${JSON.stringify(problem)}`);
        const file = await pdf(new Request("http://localhost/pdf"), params);
        const bytes = Buffer.from(await file.arrayBuffer());
        if (file.status !== 200 || bytes.subarray(0, 4).toString() !== "%PDF") problems.push(`${seed} pdf ${file.status}`);
      }
      expect(problems).toEqual([]);
    },
    280_000,
  );
});
