#!/usr/bin/env node
/**
 * Isolated load tests for Vistoly. Talks only to localhost.
 * Never point LOADTEST_APP_URL at vistoly.com or production APIs.
 */
import { createHmac } from "node:crypto";
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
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
  const cron = await runCron("/api/cron/jobs", 290_000);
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

async function authedByEndpoint(concurrency, total) {
  const users = await loadUsers(Math.min(200, LOADTEST.userCount));
  const paths = ["/api/expediente", "/api/grupo", "/api/radar", "/api/checkout"];
  const results = [];
  for (const path of paths) {
    const items = Array.from({ length: total }, (_, i) => users[i % users.length]);
    const started = Date.now();
    const samples = await mapPool(items, concurrency, (user) =>
      timed(() =>
        hit(path, {
          headers: { cookie: authCookie(signUserJwt(user.id, user.email)) },
        }),
      ),
    );
    results.push(summarize(`authed_${path}_c${concurrency}`, samples, { durationMs: Date.now() - started, concurrency, path }));
  }
  return results;
}

async function repeatedAuthedC100(rounds = 5) {
  const runs = [];
  for (let index = 0; index < rounds; index += 1) {
    runs.push(await runAuthed(100, 400));
  }
  return {
    name: "authed_apis_c100_repeats",
    runs: runs.map((row) => ({
      throughputRps: row.throughputRps,
      p95: row.p95,
      errors: row.errors,
    })),
    minRps: Math.min(...runs.map((row) => row.throughputRps)),
    maxP95: Math.max(...runs.map((row) => row.p95)),
    errors: runs.reduce((sum, row) => sum + row.errors, 0),
  };
}

async function prepareReadyCheckoutUsers(limit = 12) {
  const answers = JSON.parse(readFileSync(new URL("./complete-answers.json", import.meta.url), "utf8"));
  const lines = psql(`
    select p.id || '|' || p.email || '|' || t.id || '|' || g.id
    from public.profiles p
    join public.travelers t on t.owner_id = p.id
    join public.travel_groups g on g.owner_id = p.id
    join public.applications a on a.traveler_id = t.id
    where a.status in ('expediente', 'ds160_listo')
      and not exists (
        select 1 from public.orders o where o.group_id = g.id and o.kind = 'ds160'
      )
    order by p.email
    limit ${limit}
  `)
    .split("\n")
    .filter(Boolean);

  const ready = [];
  for (const line of lines) {
    const [userId, email, travelerId, groupId] = line.split("|");
    const cookie = authCookie(signUserJwt(userId, email));
    const saved = await hit(`/api/expediente/${travelerId}/answers`, {
      method: "PUT",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ answers }),
    });
    const reviewed = await hit(`/api/expediente/${travelerId}/review`, {
      method: "POST",
      headers: { cookie },
    });
    ready.push({
      userId,
      email,
      travelerId,
      groupId,
      saveStatus: saved.status,
      reviewStatus: reviewed.status,
      reviewBody: reviewed.text.slice(0, 200),
    });
  }
  return ready;
}

async function grupoRepeats(rounds = 5) {
  const users = await loadUsers(Math.min(200, LOADTEST.userCount));
  const runs = [];
  for (let round = 0; round < rounds; round += 1) {
    const items = Array.from({ length: 200 }, (_, i) => users[i % users.length]);
    const started = Date.now();
    const samples = await mapPool(items, 100, (user) =>
      timed(() =>
        hit("/api/grupo", {
          headers: { cookie: authCookie(signUserJwt(user.id, user.email)) },
        }),
      ),
    );
    runs.push(summarize(`grupo_c100_r${round + 1}`, samples, { durationMs: Date.now() - started, concurrency: 100 }));
  }
  return {
    name: "grupo_c100_repeats",
    runs,
    minThroughput: Math.min(...runs.map((row) => row.throughputRps)),
    maxP95: Math.max(...runs.map((row) => row.p95 ?? 0)),
  };
}

async function signWebhook(payload) {
  const secret = process.env.BOLD_WEBHOOK_SECRET || "loadtest-bold-secret";
  const rawBody = JSON.stringify(payload);
  const signature = createHmac("sha256", secret).update(Buffer.from(rawBody, "utf8").toString("base64")).digest("hex");
  return { rawBody, signature };
}

async function successfulCheckoutAndWebhooks() {
  const ready = await prepareReadyCheckoutUsers(40);
  const unlocked = ready.filter((row) => row.reviewStatus === 200);
  const checkoutStarted = Date.now();
  const checkouts = await Promise.all(
    unlocked.map(async (user) => {
      const cookie = authCookie(signUserJwt(user.userId, user.email));
      const response = await hit("/api/checkout", {
        method: "POST",
        headers: { cookie, "content-type": "application/json", "x-forwarded-for": "203.0.113.10" },
        body: JSON.stringify({ kind: "ds160", groupId: user.groupId }),
      });
      let body = null;
      try {
        body = JSON.parse(response.text);
      } catch {
        body = { raw: response.text.slice(0, 200) };
      }
      return { status: response.status, orderId: body?.orderId ?? null, amountCop: body?.amountCop ?? null };
    }),
  );
  const checkoutMs = Date.now() - checkoutStarted;

  const webhookStarted = Date.now();
  const webhookResults = await Promise.all(
    checkouts
      .filter((row) => row.orderId)
      .map(async (checkout) => {
        const order = (await rest(`orders?select=id,reference,amount_cop,status,group_id&id=eq.${checkout.orderId}`))[0];
        const payload = {
          id: `evt_ready_${order.id}`,
          type: "SALE_APPROVED",
          subject: `pay_ready_${order.id}`,
          data: {
            payment_id: `pay_ready_${order.id}`,
            amount: { currency: "COP", total: order.amount_cop },
            payment_method: "PSE",
            metadata: { reference: order.reference },
          },
        };
        const { rawBody, signature } = await signWebhook(payload);
        const concurrent = await Promise.all(
          Array.from({ length: 4 }, () =>
            hit("/api/webhooks/bold", {
              method: "POST",
              headers: { "content-type": "application/json", "x-bold-signature": signature },
              body: rawBody,
            }),
          ),
        );
        return {
          orderId: order.id,
          statuses: concurrent.map((row) => row.status),
        };
      }),
  );
  const webhookMs = Date.now() - webhookStarted;

  return {
    name: "successful_checkout_and_webhooks",
    prepared: ready.length,
    unlocked: unlocked.length,
    checkoutStatuses: checkouts.map((row) => row.status),
    checkoutMs,
    createdOrders: checkouts.filter((row) => row.orderId).length,
    webhookMs,
    webhookResults,
    paidOrders: Number(psql("select count(*) from public.orders where status = 'pagado'")),
    duplicatePayments: Number(
      psql(`select count(*) from (select order_id from public.payments group by order_id having count(*) > 1) d`),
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
  };
}

async function radarChargeAndWebhooks() {
  psql(`
    update public.radar_subscriptions
    set status = 'awaiting_confirmation',
        pending_slot_date = '2026-05-10',
        pending_slot_time = '08:30',
        pending_asc_date = '2026-05-09',
        pending_asc_time = '07:00',
        pending_expires_at = now() + interval '2 hours',
        current_appointment_date = '2026-12-01'
    where id in (
      select id from public.radar_subscriptions
      order by created_at
      offset 40
      limit 20
    )
  `);
  const lines = psql(`
    select s.owner_id || '|' || p.email || '|' || s.group_id
    from public.radar_subscriptions s
    join public.profiles p on p.id = s.owner_id
    where s.status = 'awaiting_confirmation'
      and s.pending_expires_at > now()
    order by s.created_at
    limit 20
  `)
    .split("\n")
    .filter(Boolean);

  const confirms = [];
  for (const line of lines) {
    const [userId, email, groupId] = line.split("|");
    const response = await hit("/api/radar/confirm", {
      method: "POST",
      headers: {
        cookie: authCookie(signUserJwt(userId, email)),
        "content-type": "application/json",
      },
      body: JSON.stringify({ action: "confirm_slot" }),
    });
    let body = null;
    try {
      body = JSON.parse(response.text);
    } catch {
      body = { raw: response.text.slice(0, 200) };
    }
    confirms.push({
      status: response.status,
      groupId,
      chargeStatus: body?.status ?? null,
      orderId: body?.orderId ?? null,
      amountCop: body?.amountCop ?? null,
    });
  }

  const charged = confirms.filter((row) => row.orderId && row.amountCop === 100000);
  const webhookResults = await Promise.all(
    charged.map(async (charge) => {
      const order = (await rest(`orders?select=id,reference,amount_cop,status,group_id,kind&id=eq.${charge.orderId}`))[0];
      const payload = {
        id: `evt_radar_${order.id}`,
        type: "SALE_APPROVED",
        subject: `pay_radar_${order.id}`,
        data: {
          payment_id: `pay_radar_${order.id}`,
          amount: { currency: "COP", total: order.amount_cop },
          payment_method: "PSE",
          metadata: { reference: order.reference },
        },
      };
      const { rawBody, signature } = await signWebhook(payload);
      const concurrent = await Promise.all(
        Array.from({ length: 4 }, () =>
          hit("/api/webhooks/bold", {
            method: "POST",
            headers: { "content-type": "application/json", "x-bold-signature": signature },
            body: rawBody,
          }),
        ),
      );
      return { orderId: order.id, amountCop: order.amount_cop, statuses: concurrent.map((row) => row.status) };
    }),
  );

  return {
    name: "radar_charge_and_webhooks",
    attempted: confirms.length,
    charged: charged.length,
    confirmStatuses: confirms.map((row) => row.status),
    amounts: charged.map((row) => row.amountCop),
    webhookResults,
    paidRadarOrders: Number(psql("select count(*) from public.orders where kind = 'radar' and status = 'pagado'")),
    duplicateRadarPayments: Number(
      psql(`
        select count(*) from (
          select p.order_id
          from public.payments p
          join public.orders o on o.id = p.order_id
          where o.kind = 'radar'
          group by p.order_id
          having count(*) > 1
        ) d
      `),
    ),
    paidRadarWithoutService: Number(
      psql(`
        select count(*)
        from public.orders o
        join public.travel_groups g on g.id = o.group_id
        where o.kind = 'radar' and o.status = 'pagado' and g.radar_paid_at is null
      `),
    ),
  };
}

async function missingWebhookReconcile() {
  const ready = await prepareReadyCheckoutUsers(8);
  const unlocked = ready.filter((row) => row.reviewStatus === 200);
  const checkouts = [];
  for (const user of unlocked) {
    const cookie = authCookie(signUserJwt(user.userId, user.email));
    const response = await hit("/api/checkout", {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ kind: "ds160", groupId: user.groupId }),
    });
    let body = null;
    try {
      body = JSON.parse(response.text);
    } catch {
      body = {};
    }
    checkouts.push({ status: response.status, orderId: body?.orderId ?? null });
  }

  const boldBase = process.env.BOLD_API_URL || "http://127.0.0.1:3200";
  for (const checkout of checkouts.filter((row) => row.orderId)) {
    const order = (await rest(`orders?select=id,reference,amount_cop,payment_link,status&id=eq.${checkout.orderId}`))[0];
    await fetch(`${boldBase}/loadtest/paid`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        id: order.payment_link,
        total: order.amount_cop,
        reference: order.reference,
        transactionId: `recon_${order.id}`,
      }),
    });
  }

  const reconcile = await runCron("/api/cron/reconcile-payments", 120_000);
  await runCron("/api/cron/jobs", 180_000);

  const orderIds = checkouts.map((row) => row.orderId).filter(Boolean);
  const paid = orderIds.length
    ? Number(psql(`select count(*) from public.orders where id in (${orderIds.map((id) => `'${id}'`).join(",")}) and status = 'pagado'`))
    : 0;
  const unfulfilled = orderIds.length
    ? Number(
        psql(`
          select count(*) from public.orders o
          where o.id in (${orderIds.map((id) => `'${id}'`).join(",")})
            and o.status = 'pagado'
            and exists (
              select 1 from public.applications a
              where a.group_id = o.group_id
                and a.status in ('escaner', 'expediente', 'ds160_listo')
            )
        `),
      )
    : 0;

  return {
    name: "missing_webhook_reconcile",
    prepared: ready.length,
    unlocked: unlocked.length,
    checkoutStatuses: checkouts.map((row) => row.status),
    reconcile,
    paid,
    unfulfilledPaidOrders: unfulfilled,
    duplicatePayments: Number(
      psql(`select count(*) from (select order_id from public.payments group by order_id having count(*) > 1) d`),
    ),
  };
}

async function jobsBudgetProbe() {
  psql(`
    insert into public.message_log (user_id, channel, category, template_key, status, scheduled_for)
    select id, 'email', 'transactional', 'radar_slot_found', 'queued', now()
    from public.profiles
    order by email
    offset 200
    limit 30
  `);
  const started = Date.now();
  const cron = await runCron("/api/cron/jobs", 290_000);
  return {
    name: "jobs_budget_probe",
    wallMs: Date.now() - started,
    status: cron.status,
    elapsedMs: cron.body?.elapsedMs ?? cron.ms,
    budgetMs: cron.body?.budgetMs ?? null,
    prioritySent: cron.body?.priorityDrain?.sent ?? null,
    drainedSent: cron.body?.drained?.sent ?? null,
    radarJobs: (cron.body?.jobs ?? []).filter((job) => job.kind === "radar_tick_batch"),
    dueRemaining: cron.body?.dueRemaining ?? null,
    underLimit: (cron.body?.elapsedMs ?? cron.ms) < 300_000,
  };
}

async function sharedIpRateLimit() {
  const lines = psql(`
    select p.id || '|' || p.email
    from public.profiles p
    order by p.email
    offset 400
    limit 20
  `)
    .split("\n")
    .filter(Boolean);
  const statuses = [];
  for (const line of lines) {
    const [userId, email] = line.split("|");
    const response = await hit("/api/checkout", {
      method: "POST",
      headers: {
        cookie: authCookie(signUserJwt(userId, email)),
        "content-type": "application/json",
        "x-forwarded-for": "198.51.100.20",
      },
      body: JSON.stringify({ kind: "ds160" }),
    });
    statuses.push(response.status);
  }
  return {
    name: "shared_ip_rate_limit",
    users: statuses.length,
    statuses,
    blockedBySharedIp: statuses.filter((status) => status === 429).length,
  };
}

async function ley2300Delivery() {
  const users = psql(`
    select id from public.profiles order by email offset 400 limit 5
  `)
    .split("\n")
    .filter(Boolean);
  psql(`
    insert into public.message_log (user_id, channel, category, template_key, status, scheduled_for)
    select id, 'email', 'transactional', 'checkout_ready', 'queued', '2026-12-27T14:00:00Z'
    from public.profiles
    where id in (${users.map((id) => `'${id}'`).join(",")})
  `);

  const { writeFileSync } = await import("node:fs");
  writeFileSync("/tmp/vistoly-load/mock-resend-fail-first", "1");
  const sunday = await fetch(`${LOADTEST.appUrl}/api/cron/jobs`, {
    headers: {
      authorization: `Bearer ${LOADTEST.cronSecret}`,
      "x-vistoly-loadtest-now": "2026-12-27T15:00:00.000Z",
    },
  });
  const sundayBody = await sunday.json();
  const queuedAfterSunday = Number(
    psql(`select count(*) from public.message_log where user_id in (${users.map((id) => `'${id}'`).join(",")}) and template_key = 'checkout_ready' and status = 'queued'`),
  );

  const mondayHeaders = {
    authorization: `Bearer ${LOADTEST.cronSecret}`,
    "x-vistoly-loadtest-now": "2026-12-28T15:00:00.000Z",
  };
  const mondayDrains = [];
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const response = await fetch(`${LOADTEST.appUrl}/api/cron/jobs`, { headers: mondayHeaders });
    const body = await response.json();
    mondayDrains.push(body.drained ?? null);
    const sentNow = Number(
      psql(`select count(*) from public.message_log where user_id in (${users.map((id) => `'${id}'`).join(",")}) and template_key = 'checkout_ready' and status = 'sent'`),
    );
    if (sentNow >= 5) break;
  }
  const concurrent = await Promise.all([
    fetch(`${LOADTEST.appUrl}/api/cron/jobs`, { headers: mondayHeaders }),
    fetch(`${LOADTEST.appUrl}/api/cron/jobs`, { headers: mondayHeaders }),
  ]);

  const sent = Number(
    psql(`select count(*) from public.message_log where user_id in (${users.map((id) => `'${id}'`).join(",")}) and template_key = 'checkout_ready' and status = 'sent'`),
  );
  const failed = Number(
    psql(`select count(*) from public.message_log where user_id in (${users.map((id) => `'${id}'`).join(",")}) and template_key = 'checkout_ready' and status = 'failed'`),
  );
  const duplicates = Number(
    psql(`
      select count(*) from (
        select user_id, template_key
        from public.message_log
        where user_id in (${users.map((id) => `'${id}'`).join(",")})
          and template_key = 'checkout_ready'
          and status = 'sent'
        group by user_id, template_key
        having count(*) > 1
      ) d
    `),
  );

  try {
    const { unlinkSync } = await import("node:fs");
    unlinkSync("/tmp/vistoly-load/mock-resend-fail-first");
  } catch {
    // Flag is local-only.
  }
  return {
    name: "ley_2300_delivery",
    sundayStatus: sunday.status,
    sundayDrained: sundayBody.drained ?? null,
    queuedAfterSunday,
    mondayDrains,
    concurrentStatuses: concurrent.map((row) => row.status),
    sent,
    failed,
    duplicates,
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
  results.authedRepeats = await repeatedAuthedC100(5);
  results.authedByEndpoint = await authedByEndpoint(100, 200);
  results.grupoRepeats = await grupoRepeats(5);

  results.scenarios.push(await runCron("/api/cron/vault-retention", 120_000));
  results.scenarios.push(await runCron("/api/cron/sequences", 240_000));
  results.scenarios.push(await runCron("/api/cron/reconcile-payments", 60_000));
  results.scenarios.push(await overlappingRadar(260_000));
  results.scenarios.push(await runCron("/api/cron/jobs", 290_000));
  results.paymentIntegrity = await paymentIntegrity();
  results.concurrentCheckout = await concurrentCheckout();
  results.checkoutRateLimit = await checkoutRateLimit();
  results.jobRetry = await jobRetryProbe();
  results.sharedIpRateLimit = await sharedIpRateLimit();
  results.ley2300Delivery = await ley2300Delivery();
  results.successfulCheckout = await successfulCheckoutAndWebhooks();
  results.radarCharge = await radarChargeAndWebhooks();
  results.missingWebhookReconcile = await missingWebhookReconcile();
  results.jobsBudget = await jobsBudgetProbe();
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
