#!/usr/bin/env node
/**
 * Seed synthetic users into the isolated local Postgres used by load tests.
 * Never point this at production.
 */
import { createCipheriv, randomBytes, randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { LOADTEST } from "./env.mjs";

const USERS = LOADTEST.userCount;
const RADARS = Math.min(LOADTEST.radarCount, USERS);

function assertLocal() {
  const url = process.env.DATABASE_URL || "postgresql://postgres@127.0.0.1:5432/vistoly_load";
  if (!/127\.0\.0\.1|localhost/.test(url) || /supabase\.co|vistoly\.com/.test(url)) {
    throw new Error("Refusing to seed a non-local database");
  }
  return url;
}

function wrapDek(dek, master) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", master, iv);
  const ciphertext = Buffer.concat([cipher.update(dek), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64");
}

function encryptSecret(plaintext, dek) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", dek, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return JSON.stringify({
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
    dekVersion: 1,
  });
}

function psql(sql) {
  const result = spawnSync(
    "sudo",
    ["-u", "postgres", "psql", "-d", "vistoly_load", "-v", "ON_ERROR_STOP=1", "-q", "-c", sql],
    { encoding: "utf8" },
  );
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || "psql failed");
  }
  return result.stdout;
}

function copy(table, columns, rows) {
  const payload = rows.map((row) => row.map((value) => (value === null ? "\\N" : String(value))).join("\t")).join("\n");
  const result = spawnSync(
    "sudo",
    ["-u", "postgres", "psql", "-d", "vistoly_load", "-v", "ON_ERROR_STOP=1", "-q", "-c", `copy ${table} (${columns.join(",")}) from stdin`],
    { encoding: "utf8", input: payload + "\n" },
  );
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || `copy ${table} failed`);
  }
}

assertLocal();
const master = Buffer.from(LOADTEST.vaultMasterKey, "base64");
if (master.length !== 32) throw new Error("VAULT_MASTER_KEY_ENV must be 32 bytes");

console.log(`Resetting synthetic data for ${USERS} users / ${RADARS} radars`);
psql(`
truncate table
  public.background_jobs,
  public.rate_limit_buckets,
  public.radar_events,
  public.radar_subscriptions,
  public.whatsapp_inbound_events,
  public.message_log,
  public.revenue_ledger,
  public.payments,
  public.payment_events,
  public.orders,
  public.coherence_flags,
  public.vault_documents,
  public.applications,
  public.group_members,
  public.travelers,
  public.travel_groups,
  public.consent_logs,
  public.event_logs,
  public.agency_commissions,
  public.agency_members,
  public.agencies,
  public.group_invites,
  public.ais_proxy_probes,
  public.profiles,
  auth.users
restart identity cascade;
`);

psql(`
insert into public.visa_schemas (id, version, destination, origin_packs, cards_json, rules_json)
values ('us-b1b2', '2026.12.2', 'US', array['CO'], '[]'::jsonb, '[]'::jsonb)
on conflict (id, version) do nothing;
`);

const now = new Date();
const due = new Date(now.getTime() - 60_000).toISOString();
const expiredPending = new Date(now.getTime() - 5 * 60_000).toISOString();
const users = [];
const profiles = [];
const groups = [];
const travelers = [];
const members = [];
const applications = [];
const radars = [];
const documents = [];
const orders = [];
const messages = [];
const consents = [];

for (let i = 0; i < USERS; i += 1) {
  const userId = randomUUID();
  const groupId = randomUUID();
  const travelerId = randomUUID();
  const applicationId = randomUUID();
  const dek = randomBytes(32);
  const email = `load${i}@example.test`;
  users.push([
    userId,
    "00000000-0000-0000-0000-000000000000",
    "authenticated",
    "authenticated",
    email,
    "x",
    now.toISOString(),
    "{}",
    "{}",
    now.toISOString(),
    now.toISOString(),
    "f",
  ]);
  groups.push([groupId, userId, "\\N", now.toISOString()]);
  travelers.push([
    travelerId,
    userId,
    "CO",
    wrapDek(dek, master),
    "env",
    "f",
    now.toISOString(),
    1,
    "\\N",
  ]);
  members.push([groupId, travelerId, "titular", "f", "\\N", now.toISOString()]);
  const status = i % 7 === 0 ? "ds160_listo" : i % 5 === 0 ? "pagado" : "expediente";
  applications.push([
    applicationId,
    travelerId,
    groupId,
    "us-b1b2",
    "2026.12.2",
    "\\N",
    "\\N",
    status,
    "\\N",
    "\\N",
    "f",
    now.toISOString(),
    "{}",
    "\\N",
    "\\N",
    now.toISOString(),
  ]);
  consents.push([
    randomUUID(),
    userId,
    "marketing",
    "web",
    "2026-12-18.marketing.v1",
    "t",
    "\\N",
    now.toISOString(),
    "\\N",
    "seed",
  ]);

  if (i < RADARS) {
    const radarId = randomUUID();
    const awaiting = i < 40;
    radars.push([
      radarId,
      groupId,
      userId,
      awaiting ? "awaiting_confirmation" : "active",
      "alert_only",
      "es-co",
      25,
      26,
      "t",
      `SCH${100000 + i}`,
      "2026-12-01",
      "2026-05-01",
      "2026-11-01",
      encryptSecret("radar@example.com", dek),
      encryptSecret("secret", dek),
      encryptSecret("mock-yatri-session", dek),
      "\\N",
      0,
      0,
      0,
      "\\N",
      due,
      "\\N",
      "\\N",
      awaiting ? "2026-05-10" : "\\N",
      awaiting ? "08:30" : "\\N",
      awaiting ? "2026-05-09" : "\\N",
      awaiting ? "07:00" : "\\N",
      awaiting ? expiredPending : "\\N",
      "\\N",
      now.toISOString(),
      now.toISOString(),
    ]);
  }

  if (i < 1500) {
    documents.push([
      randomUUID(),
      travelerId,
      "passport_image",
      "\\N",
      `vault/${travelerId}/passport.jpg`,
      new Date(now.getTime() - 86400_000).toISOString(),
      now.toISOString(),
      now.toISOString(),
    ]);
  }

  if (i < 200) {
    orders.push([
      randomUUID(),
      groupId,
      "ds160",
      199000,
      1,
      `load_pending_${i}`,
      "pendiente",
      now.toISOString(),
      "bold",
      `LNK_LOAD_${i}`,
    ]);
  }

  if (i < 300) {
    messages.push([
      randomUUID(),
      userId,
      "email",
      "transactional",
      "checkout_ready",
      "queued",
      new Date(now.getTime() - 3600_000).toISOString(),
      "\\N",
      now.toISOString(),
    ]);
  }
}

copy(
  "auth.users",
  [
    "id",
    "instance_id",
    "aud",
    "role",
    "email",
    "encrypted_password",
    "email_confirmed_at",
    "raw_app_meta_data",
    "raw_user_meta_data",
    "created_at",
    "updated_at",
    "is_anonymous",
  ],
  users,
);

// handle_new_user trigger creates profiles; keep emails in sync.
psql(`update public.profiles p set email = u.email from auth.users u where p.id = u.id;`);

copy("public.travel_groups", ["id", "owner_id", "radar_paid_at", "created_at"], groups);
copy(
  "public.travelers",
  ["id", "owner_id", "country_origin", "dek_wrapped", "dek_provider", "keep_vault", "created_at", "dek_version", "deleted_at"],
  travelers,
);
copy(
  "public.group_members",
  ["group_id", "traveler_id", "role", "is_minor", "guardian_traveler_id", "created_at"],
  members,
);
copy(
  "public.applications",
  [
    "id",
    "traveler_id",
    "group_id",
    "schema_id",
    "schema_version",
    "answers_enc",
    "axis_words",
    "status",
    "ceac_app_id_enc",
    "previous_application_id",
    "is_second_attempt",
    "created_at",
    "ds160_progress",
    "status_changed_at",
    "interview_reported_at",
    "last_activity_at",
  ],
  applications,
);
copy(
  "public.consent_logs",
  ["id", "subject_id", "purpose", "channel", "text_version", "granted", "ip_hash", "created_at", "prev_hash", "hash"],
  consents,
);

if (radars.length) {
  copy(
    "public.radar_subscriptions",
    [
      "id",
      "group_id",
      "owner_id",
      "status",
      "mode",
      "country_code",
      "consulate_facility_id",
      "asc_facility_id",
      "needs_asc",
      "schedule_id",
      "current_appointment_date",
      "target_min_date",
      "target_max_date",
      "ais_email_enc",
      "ais_password_enc",
      "ais_session_enc",
      "proxy_session_id",
      "checks_last_24h",
      "logins_last_24h",
      "consecutive_empty_count",
      "last_checked_at",
      "next_check_at",
      "cooldown_until",
      "last_verified_date",
      "pending_slot_date",
      "pending_slot_time",
      "pending_asc_date",
      "pending_asc_time",
      "pending_expires_at",
      "mandate_consent_id",
      "created_at",
      "updated_at",
    ],
    radars,
  );
}

if (documents.length) {
  copy(
    "public.vault_documents",
    ["id", "traveler_id", "kind", "ciphertext", "storage_path", "expires_at", "created_at", "updated_at"],
    documents,
  );
}

if (orders.length) {
  copy(
    "public.orders",
    ["id", "group_id", "kind", "amount_cop", "people_count", "reference", "status", "created_at", "provider", "payment_link"],
    orders,
  );
}

if (messages.length) {
  copy(
    "public.message_log",
    ["id", "user_id", "channel", "category", "template_key", "status", "scheduled_for", "sent_at", "created_at"],
    messages,
  );
}

const counts = psql(`
select 'users' as k, count(*) from auth.users
union all select 'profiles', count(*) from public.profiles
union all select 'radars', count(*) from public.radar_subscriptions
union all select 'docs', count(*) from public.vault_documents
union all select 'pending_orders', count(*) from public.orders where status = 'pendiente'
union all select 'queued_messages', count(*) from public.message_log where status = 'queued';
`);
console.log(counts);
console.log("Seed complete");
