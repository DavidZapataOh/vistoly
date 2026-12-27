#!/usr/bin/env node
/**
 * Drain a Monday Ley 2300 backlog on the production jobs cadence.
 * Talks only to localhost. Never point this at production.
 */
import { writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { LOADTEST } from "./env.mjs";

function assertLocal(url) {
  if (!/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(url)) {
    throw new Error(`Refusing non-local URL: ${url}`);
  }
}

assertLocal(LOADTEST.appUrl);

function psql(sql) {
  const result = spawnSync(
    "sudo",
    ["-u", "postgres", "psql", "-d", "vistoly_load", "-v", "ON_ERROR_STOP=1", "-t", "-A", "-c", sql],
    { encoding: "utf8" },
  );
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || "psql failed");
  return result.stdout.trim();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function cronJobs() {
  const started = Date.now();
  const response = await fetch(`${LOADTEST.appUrl}/api/cron/jobs`, {
    headers: {
      authorization: `Bearer ${LOADTEST.cronSecret}`,
      "x-vistoly-loadtest-now": "2026-12-28T15:00:00.000Z",
    },
    signal: AbortSignal.timeout(290_000),
  });
  const body = await response.json().catch(() => null);
  return { status: response.status, ms: Date.now() - started, body };
}

function snapshot() {
  return {
    queued: Number(psql("select count(*) from public.message_log where status in ('queued', 'failed')")),
    sent: Number(psql("select count(*) from public.message_log where status = 'sent'")),
    radarQueued: Number(
      psql("select count(*) from public.message_log where template_key in ('radar_slot_found', 'radar_charge_link') and status in ('queued', 'failed')"),
    ),
    radarSent: Number(
      psql("select count(*) from public.message_log where template_key in ('radar_slot_found', 'radar_charge_link') and status = 'sent'"),
    ),
    duplicates: Number(
      psql(`
        select count(*) from (
          select user_id, template_key
          from public.message_log
          where status = 'sent'
          group by user_id, template_key
          having count(*) > 1
        ) d
      `),
    ),
  };
}

async function main() {
  const outDir = process.env.LOADTEST_OUT || "/tmp/vistoly-load/results";
  mkdirSync(outDir, { recursive: true });
  const target = Number(process.env.LOADTEST_BACKLOG || 6114);
  const radarAlerts = 40;

  psql(`
    insert into public.message_log (user_id, channel, category, template_key, status, scheduled_for)
    select id, 'email', 'transactional', 'checkout_ready', 'queued', '2026-12-28T12:00:00Z'
    from public.profiles
    order by email
    limit ${target}
  `);
  psql(`
    insert into public.message_log (user_id, channel, category, template_key, status, scheduled_for)
    select id, 'email', 'transactional', 'radar_slot_found', 'queued', '2026-12-28T12:00:00Z'
    from public.profiles
    order by email
    offset 100
    limit ${radarAlerts}
  `);

  const before = snapshot();
  const started = Date.now();
  const invocations = [];
  const inflight = [];
  const horizonMs = 70 * 60_000;

  for (let minute = 0; minute < 70; minute += 1) {
    const wait = started + minute * 60_000 - Date.now();
    if (wait > 0) await sleep(wait);
    const task = cronJobs().then((result) => {
      invocations.push({
        minute,
        status: result.status,
        ms: result.ms,
        elapsedMs: result.body?.elapsedMs ?? result.ms,
        prioritySent: result.body?.priorityDrain?.sent ?? null,
        drainedSent: result.body?.drained?.sent ?? null,
        snapshot: snapshot(),
      });
    });
    inflight.push(task);
    const current = snapshot();
    if (current.queued === 0) break;
    if (Date.now() - started > horizonMs) break;
  }

  await Promise.all(inflight);
  const after = snapshot();
  const first = invocations[0] ?? null;
  const result = {
    name: "monday_backlog_drain",
    schedule: "* * * * *",
    providerLimitPerSecond: Number(process.env.RESEND_MAX_PER_SECOND || 2),
    target,
    radarAlerts,
    before,
    after,
    ms: Date.now() - started,
    firstInvocation: first,
    radarClearedBeforeBulk:
      first?.snapshot?.radarQueued === 0 || (first?.prioritySent ?? 0) > 0,
    invocations,
    drained: after.queued === 0,
    duplicates: after.duplicates,
  };
  const outFile = `${outDir}/drain-backlog.json`;
  writeFileSync(outFile, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
