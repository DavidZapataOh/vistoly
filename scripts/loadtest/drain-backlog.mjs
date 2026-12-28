#!/usr/bin/env node
/**
 * Short Monday backlog drain against localhost only.
 * Never point this at production.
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

async function cronJobs(timeoutMs = 90_000) {
  const started = Date.now();
  try {
    const response = await fetch(`${LOADTEST.appUrl}/api/cron/jobs`, {
      headers: {
        authorization: `Bearer ${LOADTEST.cronSecret}`,
        "x-vistoly-loadtest-now": "2026-12-28T15:00:00.000Z",
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await response.json().catch(() => null);
    return { status: response.status, ms: Date.now() - started, body };
  } catch (error) {
    return {
      status: 0,
      ms: Date.now() - started,
      body: { error: error instanceof Error ? error.message : "cron_failed" },
    };
  }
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
          select user_id, template_key, channel
          from public.message_log
          where status = 'sent'
          group by user_id, template_key, channel
          having count(*) > 1
        ) d
      `),
    ),
  };
}

async function main() {
  const outDir = process.env.LOADTEST_OUT || "/tmp/vistoly-load/results";
  mkdirSync(outDir, { recursive: true });
  const bulk = Number(process.env.LOADTEST_BACKLOG || 400);
  const radarAlerts = Number(process.env.LOADTEST_RADAR_ALERTS || 20);

  psql(`
    delete from public.message_log
    where template_key in ('checkout_ready', 'radar_slot_found', 'radar_charge_link')
      and status in ('queued', 'failed', 'sent', 'skipped');
  `);
  psql(`
    insert into public.message_log (user_id, channel, category, template_key, status, scheduled_for)
    select id, 'email', 'transactional', 'checkout_ready', 'queued', '2026-12-28T12:00:00Z'
    from public.profiles
    order by email
    limit ${bulk}
  `);
  psql(`
    insert into public.message_log (user_id, channel, category, template_key, status, scheduled_for)
    select id, 'email', 'transactional', 'radar_slot_found', 'queued', '2026-12-28T12:00:00Z'
    from public.profiles
    order by email
    offset 50
    limit ${radarAlerts}
  `);
  psql(`
    insert into public.message_log (user_id, channel, category, template_key, status, scheduled_for)
    select id, 'email', 'transactional', 'checkout_ready', 'queued', '2026-12-28T12:00:00Z'
    from public.profiles
    order by email
    limit 10
  `);

  const before = snapshot();
  const started = Date.now();
  const first = cronJobs(90_000);
  await new Promise((resolve) => setTimeout(resolve, 250));
  const overlap = cronJobs(30_000);
  const [firstResult, overlapResult] = await Promise.all([first, overlap]);
  const afterFirstWave = snapshot();

  let followUp = null;
  if (afterFirstWave.queued > 0) {
    followUp = await cronJobs(90_000);
  }
  const after = snapshot();
  const result = {
    name: "monday_backlog_drain_bounded",
    bulk,
    radarAlerts,
    duplicateQueuedCheckoutReady: 10,
    before,
    afterFirstWave,
    after,
    ms: Date.now() - started,
    firstInvocation: {
      status: firstResult.status,
      ms: firstResult.ms,
      elapsedMs: firstResult.body?.elapsedMs ?? firstResult.ms,
      priorityDrain: firstResult.body?.priorityDrain ?? null,
      drained: firstResult.body?.drained ?? null,
    },
    overlappingInvocation: {
      status: overlapResult.status,
      ms: overlapResult.ms,
      elapsedMs: overlapResult.body?.elapsedMs ?? overlapResult.ms,
      priorityDrain: overlapResult.body?.priorityDrain ?? null,
      drained: overlapResult.body?.drained ?? null,
      error: overlapResult.body?.error ?? null,
    },
    followUp: followUp
      ? {
          status: followUp.status,
          ms: followUp.ms,
          elapsedMs: followUp.body?.elapsedMs ?? followUp.ms,
          drained: followUp.body?.drained ?? null,
        }
      : null,
    radarCleared: after.radarQueued === 0 && after.radarSent >= radarAlerts,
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
