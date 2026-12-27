#!/usr/bin/env node
/**
 * Measure radar throughput with simulated AIS latency.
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

async function cron(path, timeoutMs) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${LOADTEST.appUrl}${path}`, {
      headers: { authorization: `Bearer ${LOADTEST.cronSecret}` },
      signal: controller.signal,
    });
    const body = await response.json().catch(() => null);
    return { status: response.status, ms: Date.now() - started, body };
  } finally {
    clearTimeout(timer);
  }
}

function snapshot() {
  return {
    total: Number(psql("select count(*) from public.radar_subscriptions")),
    checked: Number(psql("select count(*) from public.radar_subscriptions where last_checked_at is not null")),
    due: Number(psql("select public.count_due_radar_subscriptions()")),
    queuedJobs: Number(
      psql("select count(*) from public.background_jobs where kind = 'radar_tick_batch' and status in ('queued', 'running', 'failed')"),
    ),
    overChecks: Number(psql("select count(*) from public.radar_subscriptions where checks_last_24h > 70")),
    overLogins: Number(psql("select count(*) from public.radar_subscriptions where logins_last_24h > 2")),
    duplicateChecks: Number(
      psql(`
        select count(*) from (
          select subscription_id
          from public.radar_events
          where event_type in ('check_empty', 'slot_found', 'check_ok')
          group by subscription_id
          having count(*) > 1
        ) d
      `),
    ),
  };
}

async function main() {
  const outDir = process.env.LOADTEST_OUT || "/tmp/vistoly-load/results";
  mkdirSync(outDir, { recursive: true });
  const startedAt = new Date().toISOString();
  const before = snapshot();

  const fleetStarted = Date.now();
  const single = await cron("/api/cron/ais-radar", 280_000);
  const afterSingle = snapshot();

  const workerRounds = [];
  while (Date.now() - fleetStarted < 20 * 60_000) {
    const current = snapshot();
    if (current.due === 0 && current.checked >= current.total) break;
    const roundStarted = Date.now();
    const worker = await cron("/api/cron/jobs", 280_000);
    workerRounds.push({
      ms: Date.now() - roundStarted,
      processed: (worker.body?.jobs ?? []).map((job) => job.processed ?? job.status),
      dueRemaining: worker.body?.dueRemaining ?? null,
      workersEnqueued: worker.body?.workersEnqueued ?? null,
      snapshot: snapshot(),
    });
  }

  const afterFleet = snapshot();
  const fleetMs = Date.now() - fleetStarted;
  const result = {
    name: "radar_latency_fleet",
    startedAt,
    finishedAt: new Date().toISOString(),
    latencyMs: Number(process.env.AIS_MOCK_LATENCY_MS || 0),
    concurrency: Number(process.env.AIS_RADAR_CONCURRENCY || 4),
    before,
    singleInvocation: {
      ...single,
      checkedAfter: afterSingle.checked,
      dueAfter: afterSingle.due,
      workersEnqueued: single.body?.workersEnqueued ?? null,
      dueRemaining: single.body?.dueRemaining ?? null,
      throughputPerMin:
        single.ms > 0 ? Number((((afterSingle.checked - before.checked) / single.ms) * 60_000).toFixed(2)) : null,
    },
    fleet: {
      ms: fleetMs,
      rounds: workerRounds.length,
      after: afterFleet,
      allChecked: afterFleet.checked >= afterFleet.total && afterFleet.due === 0,
      withinTwentyMinutes: fleetMs <= 20 * 60_000 && afterFleet.checked >= afterFleet.total && afterFleet.due === 0,
    },
    workerRounds,
  };

  const outFile = `${outDir}/radar-latency.json`;
  writeFileSync(outFile, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
