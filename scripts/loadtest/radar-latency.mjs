#!/usr/bin/env node
/**
 * Measure radar coverage against the production cron schedule.
 * Talks only to localhost. Never point this at production.
 *
 * Production:
 * - /api/cron/ais-radar every 5 minutes
 * - /api/cron/jobs every minute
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
  } catch (error) {
    return {
      status: 0,
      ms: Date.now() - started,
      body: { error: error instanceof Error ? error.message : "cron_failed" },
    };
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const outDir = process.env.LOADTEST_OUT || "/tmp/vistoly-load/results";
  mkdirSync(outDir, { recursive: true });
  const startedAt = new Date().toISOString();
  const before = snapshot();
  const fleetStarted = Date.now();
  const horizonMinutes = Number(process.env.LOADTEST_RADAR_HORIZON_MIN || 8);
  const horizonMs = horizonMinutes * 60_000;
  const invocations = [];
  const inflight = [];

  const fire = (path, minute) => {
    const task = cron(path, 290_000).then((result) => {
      invocations.push({
        minute,
        path,
        status: result.status,
        ms: result.ms,
        processed: result.body?.processed ?? null,
        dueRemaining: result.body?.dueRemaining ?? null,
        workersEnqueued: result.body?.workersEnqueued ?? null,
        elapsedMs: result.body?.elapsedMs ?? result.ms,
        jobs: result.body?.jobs ?? null,
      });
      return result;
    });
    inflight.push(task);
  };

  for (let minute = 0; minute <= horizonMinutes; minute += 1) {
    const wait = fleetStarted + minute * 60_000 - Date.now();
    if (wait > 0) await sleep(wait);
    if (minute % 5 === 0) fire("/api/cron/ais-radar", minute);
    fire("/api/cron/jobs", minute);
    const current = snapshot();
    if (current.due === 0 && current.checked >= current.total) break;
    if (Date.now() - fleetStarted >= horizonMs && minute >= horizonMinutes) break;
  }

  await Promise.all(inflight);
  const afterFleet = snapshot();
  const fleetMs = Date.now() - fleetStarted;
  const firstRadar = invocations.find((row) => row.path === "/api/cron/ais-radar");
  const result = {
    name: "radar_latency_production_schedule",
    startedAt,
    finishedAt: new Date().toISOString(),
    schedule: {
      aisRadar: "*/5 * * * *",
      jobs: "* * * * *",
      note: "Invocations were fired on the production cadence and allowed to overlap. Workers were not looped continuously.",
    },
    latencyMs: Number(process.env.AIS_MOCK_LATENCY_MS || 0),
    concurrency: Number(process.env.AIS_RADAR_CONCURRENCY || 4),
    before,
    singleInvocation: firstRadar
      ? {
          ...firstRadar,
          throughputPerMin:
            firstRadar.ms > 0
              ? Number(((((afterFleet.checked && firstRadar.processed) || 0) / firstRadar.ms) * 60_000).toFixed(2))
              : null,
        }
      : null,
    fleet: {
      ms: fleetMs,
      invocations: invocations.length,
      after: afterFleet,
      allChecked: afterFleet.checked >= afterFleet.total && afterFleet.due === 0,
      horizonMinutes,
      withinHorizon: fleetMs <= horizonMs + 30_000 && afterFleet.checked >= afterFleet.total && afterFleet.due === 0,
      withinTwentyMinutes: fleetMs <= 20 * 60_000 + 30_000 && afterFleet.checked >= afterFleet.total && afterFleet.due === 0,
    },
    invocations,
  };

  const outFile = `${outDir}/radar-latency.json`;
  writeFileSync(outFile, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
