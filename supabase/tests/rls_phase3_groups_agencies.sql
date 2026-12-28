-- pgTAP · Phase 3 family privacy, 6-member cap, and agency isolation
-- Run with: supabase test db   or   psql -f supabase/tests/rls_phase3_groups_agencies.sql

begin;
set search_path = public, extensions, auth;
select plan(17);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_anonymous)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), false),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'adult@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), false),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'agency-a@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), false),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'agency-b@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), false);

insert into public.profiles (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'owner@example.test'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'adult@example.test'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'agency-a@example.test'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'agency-b@example.test')
on conflict (id) do nothing;

insert into public.visa_schemas (id, version, destination, origin_packs, cards_json, rules_json)
values ('us-b1b2', '2026.12.1', 'US', array['co'], '[]'::jsonb, '[]'::jsonb)
on conflict (id, version) do nothing;

insert into public.travelers (id, owner_id) values
  ('a1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('b1111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');

insert into public.travel_groups (id, owner_id) values
  ('a2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');

insert into public.group_members (group_id, traveler_id, role, is_minor) values
  ('a2222222-2222-2222-2222-222222222222', 'a1111111-1111-1111-1111-111111111111', 'titular', false),
  ('a2222222-2222-2222-2222-222222222222', 'b1111111-1111-1111-1111-111111111111', 'acompanante', false);

insert into public.applications (id, traveler_id, group_id, schema_id, schema_version, answers_enc, status)
values
  ('a3333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'a2222222-2222-2222-2222-222222222222', 'us-b1b2', '2026.12.1', 'cipher-owner', 'expediente'),
  ('b3333333-3333-3333-3333-333333333333', 'b1111111-1111-1111-1111-111111111111', 'a2222222-2222-2222-2222-222222222222', 'us-b1b2', '2026.12.1', 'cipher-adult', 'expediente');

insert into public.vault_documents (traveler_id, kind, ciphertext)
values ('b1111111-1111-1111-1111-111111111111', 'passport_fields', 'vault-adult');

insert into public.agencies (id, name, rnt_number, referral_code) values
  ('a4444444-4444-4444-4444-444444444444', 'Agencia A', '111111', 'AGENCIAA'),
  ('b4444444-4444-4444-4444-444444444444', 'Agencia B', '222222', 'AGENCIAB');

select is(
  (select commission_rate_bps from public.agencies where id = 'a4444444-4444-4444-4444-444444444444'),
  2000,
  'new agencies default to a 20 percent commission rate'
);

select is(
  (
    select pg_get_expr(ad.adbin, ad.adrelid)
    from pg_attrdef ad
    join pg_attribute a on a.attrelid = ad.adrelid and a.attnum = ad.adnum
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relname = 'agencies'
      and a.attname = 'commission_rate_bps'
  ),
  '2000',
  'agencies.commission_rate_bps column default is 2000 bps'
);

insert into public.agency_members (agency_id, user_id, role) values
  ('a4444444-4444-4444-4444-444444444444', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'owner'),
  ('b4444444-4444-4444-4444-444444444444', 'dddddddd-dddd-dddd-dddd-dddddddddddd', 'owner');

update public.travel_groups
set agency_id = 'a4444444-4444-4444-4444-444444444444', attributed_at = now()
where id = 'a2222222-2222-2222-2222-222222222222';

-- Adult companion privacy
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.applications where id = 'b3333333-3333-3333-3333-333333333333'),
  0,
  'group owner cannot read the adult companion application'
);

select throws_ok(
  $$select count(*) from public.vault_documents where traveler_id = 'b1111111-1111-1111-1111-111111111111'$$,
  '42501',
  null,
  'group owner cannot read the adult companion vault documents'
);

select is(
  (select count(*)::int from public.travelers where id = 'b1111111-1111-1111-1111-111111111111'),
  0,
  'group owner cannot read the adult companion traveler row'
);

select is(
  (select count(*)::int from public.group_member_progress where traveler_id = 'b1111111-1111-1111-1111-111111111111'),
  1,
  'group owner can read privacy-isolated companion progress'
);

select ok(
  not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'group_member_progress'
      and column_name in ('answers_enc', 'ds160_enc', 'ciphertext', 'email', 'phone_enc')
  ),
  'group_member_progress exposes no passport, vault, or answer columns'
);

reset role;
select set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', true);
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated"}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.applications where id = 'b3333333-3333-3333-3333-333333333333'),
  1,
  'adult companion can read their own application'
);

-- Seventh member is rejected by the DB trigger
reset role;
insert into public.travelers (id, owner_id) values
  ('c1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('d1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('e1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('f1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('01111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');

insert into public.group_members (group_id, traveler_id, role, is_minor, guardian_traveler_id) values
  ('a2222222-2222-2222-2222-222222222222', 'c1111111-1111-1111-1111-111111111111', 'acompanante', true, 'a1111111-1111-1111-1111-111111111111'),
  ('a2222222-2222-2222-2222-222222222222', 'd1111111-1111-1111-1111-111111111111', 'acompanante', true, 'a1111111-1111-1111-1111-111111111111'),
  ('a2222222-2222-2222-2222-222222222222', 'e1111111-1111-1111-1111-111111111111', 'acompanante', true, 'a1111111-1111-1111-1111-111111111111'),
  ('a2222222-2222-2222-2222-222222222222', 'f1111111-1111-1111-1111-111111111111', 'acompanante', true, 'a1111111-1111-1111-1111-111111111111');

select throws_ok(
  $$insert into public.group_members (group_id, traveler_id, role, is_minor, guardian_traveler_id)
    values ('a2222222-2222-2222-2222-222222222222', '01111111-1111-1111-1111-111111111111', 'acompanante', true, 'a1111111-1111-1111-1111-111111111111')$$,
  '23514',
  'a group admits at most 6 members',
  'seventh group member is rejected at the database constraint level'
);

-- Agency isolation
select set_config('request.jwt.claim.sub', 'cccccccc-cccc-cccc-cccc-cccccccccccc', true);
select set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated"}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.agencies where id = 'a4444444-4444-4444-4444-444444444444'),
  1,
  'agency A member can read agency A'
);

select is(
  (select count(*)::int from public.agencies where id = 'b4444444-4444-4444-4444-444444444444'),
  0,
  'agency A member cannot read agency B'
);

select is(
  (select count(*)::int from public.agency_client_progress where agency_id = 'a4444444-4444-4444-4444-444444444444'),
  1,
  'agency A member can read attributed zero-PII progress'
);

select ok(
  not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'agency_client_progress'
      and column_name in ('name', 'email', 'phone', 'display_name', 'answers_enc', 'owner_id')
  ),
  'agency_client_progress exposes only zero-PII columns'
);

select is(
  (select client_code from public.agency_client_progress where group_id = 'a2222222-2222-2222-2222-222222222222'),
  'VIS-' || upper(substr(encode(sha256(convert_to('a2222222-2222-2222-2222-222222222222', 'UTF8')), 'hex'), 1, 6)),
  'agency_client_progress uses a deterministic anonymized client code'
);

reset role;
select set_config('request.jwt.claim.sub', 'dddddddd-dddd-dddd-dddd-dddddddddddd', true);
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated"}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.agency_client_progress where agency_id = 'a4444444-4444-4444-4444-444444444444'),
  0,
  'agency B member cannot read agency A client progress'
);

select is(
  (select count(*)::int from public.agency_members where agency_id = 'a4444444-4444-4444-4444-444444444444'),
  0,
  'agency B member cannot read agency A membership'
);

select is(
  (select count(*)::int from public.group_invites),
  0,
  'agency users cannot read family invite rows'
);

select * from finish();
rollback;
