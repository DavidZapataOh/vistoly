#!/usr/bin/env node
/**
 * Isolated load tests for Vistoly. Talks only to localhost.
 * Never point LOADTEST_APP_URL at vistoly.com or production APIs.
 */
import { createHmac } from "node:crypto";
import { writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { LOADTEST } from "./env.mjs";

function assertLocal(url) {
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(url)) {
    throw new Error(`Refusing non-local URL: ${url}`);
  }
}

assertLocal(LOADTEST.appUrl);
assertLocal(LOADTEST.supabaseUrl);

function percentile(values, p) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function summarize(name, samples, extra = {}) {
  const latencies = samples.map((s) => s.ms);
  const errors = samples.filter((s) => !s.ok).length;
  const durationMs = extra.durationMs ?? latencies.reduce((a, b) => a + b, 0);
  const throughput = durationMs > 0 ? (samples.length / durationMs) * 1000 : 0;
  return {
    name,
    requests: samples.length,
    errors,
    errorRate: samples.length ? errors / samples.length : 0,
    throughputRps: Number(throughput.toFixed(2)),
    p50: percentile(latencies, 50),
    p95: percentile(latencies, 95),
    p99: percentile(latencies, 99),
    max: latencies.length ? Math.max(...latencies) : null,
    ...extra,
  };
}

async function timed(fn) {
  const started = Date.now();
  try {
    const result = await fn();
    return { ok: result.ok !== false && (result.status === undefined || result.status < 500), ms: Date.now() - started, ...result };
  } catch (error) {
    return { ok: false, ms: Date.now() - started, error: error instanceof Error ? error.message : "error" };
  }
}

async function mapPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => run()));
  return results;
}

function signUserJwt(sub, email) {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const body = Buffer.from(
    JSON.stringify({
      aud: "authenticated",
      role: "authenticated",
      sub,
      email,
      iat: now,
      exp: now + 3600,
    }),
  ).toString("base64url");
  const sig = createHmac("sha256", LOADTEST.jwtSecret).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

function authCookie(token) {
  const session = {
    access_token: token,
    refresh_token: "loadtest-refresh",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: "bearer",
    user: { id: "unused" },
  };
  return `sb-127-auth-token=${encodeURIComponent(JSON.stringify(session))}`;
}

async function rest(path) {
  const response = await fetch(`${LOADTEST.supabaseUrl}/rest/v1/${path}`, {
    headers: {
      apikey: LOADTEST.serviceKey,
      Authorization: `Bearer ${LOADTEST.serviceKey}`,
    },
  });
  if (!response.ok) throw new Error(`REST ${path} ${response.status}`);
  return response.json();
}

async function restAll(path) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const response = await fetch(`${LOADTEST.supabaseUrl}/rest/v1/${path}`, {
      headers: {
        apikey: LOADTEST.serviceKey,
        Authorization: `Bearer ${LOADTEST.serviceKey}`,
        Range: `${from}-${from + 999}`,
        Prefer: "count=exact",
      },
    });
    if (!response.ok) throw new Error(`REST ${path} ${response.status}`);
    const page = await response.json();
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}

function psql(sql) {
  const result = spawnSync(
    "sudo",
    ["-u", "postgres", "psql", "-d", "vistoly_load", "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql],
    { encoding: "utf8" },
  );
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || "psql failed");
  }
  return result.stdout.trim();
}

async function loadUsers(limit) {
  const rows = await rest(`profiles?select=id,email&limit=${limit}`);
  return rows;
}

async function hit(path, options = {}) {
  const response = await fetch(`${LOADTEST.appUrl}${path}`, options);
  const text = await response.text();
  return { status: response.status, ok: response.status < 500, text };
}

async function runPublic(concurrency, total) {
  const paths = ["/", "/agencias", "/privacidad", "/terminos"];
  const items = Array.from({ length: total }, (_, i) => paths[i % paths.length]);
  const started = Date.now();
  const samples = await mapPool(items, concurrency, (path) => timed(() => hit(path)));
  return summarize(`public_pages_c${concurrency}`, samples, { durationMs: Date.now() - started, concurrency });
}

async function runAuthed(concurrency, total) {
  const users = await loadUsers(Math.min(200, LOADTEST.userCount));
  const paths = ["/api/expediente", "/api/grupo", "/api/radar", "/api/checkout"];
  const items = Array.from({ length: total }, (_, i) => ({
    user: users[i % users.length],
    path: paths[i % paths.length],
  }));
  const started = Date.now();
  const samples = await mapPool(items, concurrency, ({ user, path }) =>
    timed(() =>
      hit(path, {
        headers: { cookie: authCookie(signUserJwt(user.id, user.email)) },
      }),
    ),
  );
  return summarize(`authed_apis_c${concurrency}`, samples, { durationMs: Date.now() - started, concurrency });
}

async function runCron(path, timeoutMs) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${LOADTEST.appUrl}${path}`, {
      headers: { authorization: `Bearer ${LOADTEST.cronSecret}` },
      signal: controller.signal,
    });
    const text = await response.text();
    let body = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = { raw: text.slice(0, 300) };
    }
    return {
      name: path,
      status: response.status,
      ms: Date.now() - started,
      body,
    };
  } catch (error) {
    return {
      name: path,
      status: 0,
      ms: Date.now() - started,
      error: error instanceof Error ? error.message : "cron_failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

async function overlappingRadar(timeoutMs) {
  const started = Date.now();
  const [a, b] = await Promise.all([runCron("/api/cron/ais-radar", timeoutMs), runCron("/api/cron/ais-radar", timeoutMs)]);
  const events = await restAll("radar_events?select=subscription_id,event_type&event_type=in.(check_empty,slot_found,check_ok)");
  const counts = new Map();
  for (const row of events) {
    const key = `${row.subscription_id}:${row.event_type}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const duplicates = [...counts.values()].filter((n) => n > 1).length;
  return {
    name: "overlapping_ais_radar",
    ms: Date.now() - started,
    runs: [a, b],
    duplicateEventKeys: duplicates,
    eventRows: events.length,
  };
}

async function paymentIntegrity() {
  const orders = await rest("orders?select=id,reference,amount_cop,status,payment_link,group_id&status=eq.pendiente&limit=20");
  if (!orders.length) {
    return { name: "payment_integrity", skipped: true, reason: "no_pending_orders" };
  }
  const secret = process.env.BOLD_WEBHOOK_SECRET || "loadtest-bold-secret";
  const order = orders[0];
  const payload = {
    id: `evt_${order.id}`,
    type: "SALE_APPROVED",
    subject: `pay_${order.id}`,
    data: {
      payment_id: `pay_${order.id}`,
      amount: { currency: "COP", total: order.amount_cop },
      payment_method: "PSE",
      metadata: { reference: order.reference },
    },
  };
  const rawBody = JSON.stringify(payload);
  const signature = createHmac("sha256", secret)
    .update(Buffer.from(rawBody, "utf8").toString("base64"))
    .digest("hex");

  const send = () =>
    timed(() =>
      hit("/api/webhooks/bold", {
        method: "POST",
        headers: { "content-type": "application/json", "x-bold-signature": signature },
        body: rawBody,
      }),
    );

  const concurrent = await Promise.all([send(), send(), send(), send()]);
  const after = await rest(`orders?select=id,status,group_id&id=eq.${order.id}`);
  const payments = await rest(`payments?select=id,order_id,provider_tx_id&order_id=eq.${order.id}`);
  const apps = await rest(`applications?select=id,status,group_id&group_id=eq.${after[0]?.group_id ?? order.group_id}`);

  // Lost-payment simulation: insert a payment_events row as if the webhook
  // recorded the event, then send the same webhook again. Current code treats
  // that as a duplicate and will not fulfill the order.
  const lost = orders[1];
  let lostResult = null;
  if (lost) {
    await fetch(`${LOADTEST.supabaseUrl}/rest/v1/payment_events`, {
      method: "POST",
      headers: {
        apikey: LOADTEST.serviceKey,
        Authorization: `Bearer ${LOADTEST.serviceKey}`,
        "content-type": "application/json",
        Prefer: "return=minimal",
      },
      body: JSON.stringify({
        provider_tx_id: `pay_${lost.id}`,
        status: "SALE_APPROVED",
        checksum: `evt_${lost.id}`,
      }),
    });
    const lostPayload = {
      id: `evt_${lost.id}`,
      type: "SALE_APPROVED",
      subject: `pay_${lost.id}`,
      data: {
        payment_id: `pay_${lost.id}`,
        amount: { currency: "COP", total: lost.amount_cop },
        payment_method: "PSE",
        metadata: { reference: lost.reference },
      },
    };
    const lostRaw = JSON.stringify(lostPayload);
    const lostSig = createHmac("sha256", secret)
      .update(Buffer.from(lostRaw, "utf8").toString("base64"))
      .digest("hex");
    const lostResponse = await hit("/api/webhooks/bold", {
      method: "POST",
      headers: { "content-type": "application/json", "x-bold-signature": lostSig },
      body: lostRaw,
    });
    const lostOrder = await rest(`orders?select=id,status&id=eq.${lost.id}`);
    lostResult = {
      webhookStatus: lostResponse.status,
      orderStatus: lostOrder[0]?.status ?? null,
      lostPayment: lostOrder[0]?.status !== "pagado",
    };
  }

  return {
    name: "payment_integrity",
    concurrentWebhookStatuses: concurrent.map((row) => row.status),
    paidStatus: after[0]?.status ?? null,
    paymentRows: payments.length,
    duplicateCharge: payments.length > 1,
    applicationStatuses: [...new Set(apps.map((row) => row.status))],
    unfulfilledPaidOrder: after[0]?.status === "pagado" && apps.every((row) => row.status !== "pagado"),
    lostPaymentProbe: lostResult,
    db: {
      paidOrders: Number(psql("select count(*) from public.orders where status = 'pagado'")),
      paymentRowsForOrder: Number(psql(`select count(*) from public.payments where order_id = '${order.id}'`)),
      unfulfilledPaidOrders: Number(
        psql(`
          select count(*) from public.orders o
          where o.kind = 'ds160' and o.status = 'pagado'
            and exists (
              select 1 from public.applications a
              where a.group_id = o.group_id
                and a.status in ('escaner', 'expediente', 'ds160_listo')
            )
        `),
      ),
    },
  };
}

async function concurrentCheckout() {
  const groupId = psql(`
    select g.id
    from public.travel_groups g
    where not exists (
      select 1 from public.orders o where o.group_id = g.id and o.kind = 'ds160'
    )
    order by g.created_at, g.id
    limit 1
  `);
  if (!groupId) return { name: "concurrent_checkout", skipped: true, reason: "no_group_without_order" };

  const started = Date.now();
  const responses = await Promise.all(
    Array.from({ length: 8 }, (_, index) =>
      fetch(`${LOADTEST.supabaseUrl}/rest/v1/rpc/create_or_get_ds160_order`, {
        method: "POST",
        headers: {
          apikey: LOADTEST.serviceKey,
          Authorization: `Bearer ${LOADTEST.serviceKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          p_group_id: groupId,
          p_people_count: 1,
          p_amount_cop: 199000,
          p_reference: `load_concurrent_${index}_${Date.now()}`,
        }),
      }).then(async (response) => ({ status: response.status, body: await response.json() })),
    ),
  );
  const orderIds = [...new Set(responses.map((row) => row.body?.order_id).filter(Boolean))];
  const pending = Number(
    psql(`select count(*) from public.orders where group_id = '${groupId}' and kind = 'ds160' and status = 'pendiente'`),
  );
  const paid = Number(
    psql(`select count(*) from public.orders where group_id = '${groupId}' and kind = 'ds160' and status = 'pagado'`),
  );
  return {
    name: "concurrent_checkout",
    ms: Date.now() - started,
    statuses: responses.map((row) => row.status),
    distinctOrderIds: orderIds.length,
    pendingOrders: pending,
    paidOrders: paid,
    duplicatePendingOrders: pending > 1 || orderIds.length > 1,
    inventedPaidOrder: paid > 0,
  };
}

async function checkoutRateLimit() {
  const userLine = psql(`
    select p.id || '|' || p.email
    from public.profiles p
    order by p.email desc
    limit 1
  `);
  const [userId, email] = userLine.split("|");
  const cookie = authCookie(signUserJwt(userId, email));
  const statuses = [];
  for (let i = 0; i < 10; i += 1) {
    const response = await hit("/api/checkout", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ kind: "ds160" }),
    });
    statuses.push(response.status);
  }
  return {
    name: "checkout_rate_limit",
    statuses,
    limited: statuses.includes(429),
  };
}

async function jobRetryProbe() {
  psql(`
    insert into public.background_jobs (kind, payload, status, attempts, max_attempts, run_after)
    values ('notify_retry', '{"probe":true}'::jsonb, 'failed', 1, 8, now() - interval '1 minute')
  `);
  const before = Number(psql("select count(*) from public.background_jobs where kind = 'notify_retry'"));
  const cron = await runCron("/api/cron/jobs", 120_000);
  const succeeded = Number(
    psql("select count(*) from public.background_jobs where kind = 'notify_retry' and status = 'succeeded'"),
  );
  const failed = Number(
    psql("select count(*) from public.background_jobs where kind = 'notify_retry' and status in ('failed', 'dead', 'running')"),
  );
  return {
    name: "job_retry_probe",
    inserted: before,
    cron,
    succeeded,
    unfinished: failed,
  };
}

async function dataIntegrity() {
  const radars = await restAll("radar_subscriptions?select=id,status,pending_expires_at,checks_last_24h,logins_last_24h");
  const queued = await restAll("message_log?select=id,status,scheduled_for&status=eq.queued");
  const docs = await restAll("vault_documents?select=id");
  const pendingOrders = await restAll("orders?select=id,status&status=eq.pendiente");
  const awaitingExpired = radars.filter(
    (row) => row.status === "awaiting_confirmation" && row.pending_expires_at && new Date(row.pending_expires_at) <= new Date(),
  );
  return {
    radarRowsVisible: radars.length,
    radarChecksOverBudget: radars.filter((row) => row.checks_last_24h > 70).length,
    radarLoginsOverBudget: radars.filter((row) => row.logins_last_24h > 2).length,
    awaitingExpiredStillPending: awaitingExpired.length,
    queuedMessages: queued.length,
    vaultDocumentsVisible: docs.length,
    pendingOrdersVisible: pendingOrders.length,
    db: {
      radars: Number(psql("select count(*) from public.radar_subscriptions")),
      queuedMessages: Number(psql("select count(*) from public.message_log where status = 'queued'")),
      vaultDocuments: Number(psql("select count(*) from public.vault_documents")),
      pendingOrders: Number(psql("select count(*) from public.orders where status = 'pendiente'")),
      paidOrders: Number(psql("select count(*) from public.orders where status = 'pagado'")),
      duplicatePayments: Number(
        psql(`
          select count(*) from (
            select order_id from public.payments group by order_id having count(*) > 1
          ) d
        `),
      ),
      unfulfilledPaidOrders: Number(
        psql(`
          select count(*) from public.orders o
          where o.kind = 'ds160' and o.status = 'pagado'
            and exists (
              select 1 from public.applications a
              where a.group_id = o.group_id
                and a.status in ('escaner', 'expediente', 'ds160_listo')
            )
        `),
      ),
      awaitingExpiredStillPending: Number(
        psql(`
          select count(*) from public.radar_subscriptions
          where status = 'awaiting_confirmation'
            and pending_expires_at is not null
            and pending_expires_at <= now()
        `),
      ),
    },
  };
}

async function main() {
  const label = process.env.LOADTEST_LABEL || "run";
  const outDir = process.env.LOADTEST_OUT || "/tmp/vistoly-load/results";
  mkdirSync(outDir, { recursive: true });

  const health = await hit("/");
  if (health.status >= 500) {
    throw new Error(`App is not healthy: ${health.status}`);
  }

  const results = {
    label,
    startedAt: new Date().toISOString(),
    environment: {
      appUrl: LOADTEST.appUrl,
      supabaseUrl: LOADTEST.supabaseUrl,
      users: LOADTEST.userCount,
      radars: LOADTEST.radarCount,
      note: "Local Next.js + Postgres/PostgREST stand-in. Not Vercel and not hosted Supabase.",
    },
    scenarios: [],
  };

  for (const concurrency of [10, 50, 100, 200]) {
    results.scenarios.push(await runPublic(concurrency, concurrency * 5));
  }
  for (const concurrency of [10, 50, 100]) {
    results.scenarios.push(await runAuthed(concurrency, concurrency * 4));
  }

  results.scenarios.push(await runCron("/api/cron/vault-retention", 120_000));
  results.scenarios.push(await runCron("/api/cron/sequences", 240_000));
  results.scenarios.push(await runCron("/api/cron/reconcile-payments", 60_000));
  results.scenarios.push(await overlappingRadar(260_000));
  results.scenarios.push(await runCron("/api/cron/jobs", 180_000));
  results.paymentIntegrity = await paymentIntegrity();
  results.concurrentCheckout = await concurrentCheckout();
  results.checkoutRateLimit = await checkoutRateLimit();
  results.jobRetry = await jobRetryProbe();
  results.integrity = await dataIntegrity();
  results.finishedAt = new Date().toISOString();

  const outFile = `${outDir}/${label}.json`;
  writeFileSync(outFile, JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
  console.log(`Wrote ${outFile}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
