-- pgTAP: data isolation after progress views become security invoker.
-- Synthetic fixtures only. Existing filters must stay in force:
-- owners, group participants, agency members, and anonymous guests keep
-- their legitimate rows; unrelated users, other groups, and other agencies do not.

begin;
set search_path = public, extensions, auth;
select plan(33);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_anonymous)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'owner-a@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), false),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'guest-b@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"anonymous","providers":["anonymous"]}', '{}', now(), now(), true),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'stranger-c@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), false),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'companion-d@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), false),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'agency-a@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), false),
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'agency-b@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), false);

insert into public.profiles (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'owner-a@example.test'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'guest-b@example.test'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'stranger-c@example.test'),
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'companion-d@example.test'),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'agency-a@example.test'),
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', 'agency-b@example.test')
on conflict (id) do nothing;

insert into public.visa_schemas (id, version, destination, origin_packs, cards_json, rules_json)
values ('us-b1b2', '2026.12.1', 'US', array['co'], '[]'::jsonb, '[]'::jsonb)
on conflict (id, version) do nothing;

insert into public.travelers (id, owner_id) values
  ('a1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('b1111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  ('c1111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc'),
  ('d1111111-1111-1111-1111-111111111111', 'dddddddd-dddd-dddd-dddd-dddddddddddd');

insert into public.travel_groups (id, owner_id) values
  ('a2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('b2222222-2222-2222-2222-222222222222', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  ('c2222222-2222-2222-2222-222222222222', 'cccccccc-cccc-cccc-cccc-cccccccccccc');

insert into public.group_members (group_id, traveler_id, role, is_minor) values
  ('a2222222-2222-2222-2222-222222222222', 'a1111111-1111-1111-1111-111111111111', 'titular', false),
  ('a2222222-2222-2222-2222-222222222222', 'd1111111-1111-1111-1111-111111111111', 'acompanante', false),
  ('b2222222-2222-2222-2222-222222222222', 'b1111111-1111-1111-1111-111111111111', 'titular', false),
  ('c2222222-2222-2222-2222-222222222222', 'c1111111-1111-1111-1111-111111111111', 'titular', false);

insert into public.applications (id, traveler_id, group_id, schema_id, schema_version, answers_enc, status)
values
  ('a3333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'a2222222-2222-2222-2222-222222222222', 'us-b1b2', '2026.12.1', 'cipher-owner-a', 'expediente'),
  ('b3333333-3333-3333-3333-333333333333', 'b1111111-1111-1111-1111-111111111111', 'b2222222-2222-2222-2222-222222222222', 'us-b1b2', '2026.12.1', 'cipher-guest-b', 'escaner'),
  ('c3333333-3333-3333-3333-333333333333', 'c1111111-1111-1111-1111-111111111111', 'c2222222-2222-2222-2222-222222222222', 'us-b1b2', '2026.12.1', 'cipher-stranger-c', 'expediente'),
  ('d3333333-3333-3333-3333-333333333333', 'd1111111-1111-1111-1111-111111111111', 'a2222222-2222-2222-2222-222222222222', 'us-b1b2', '2026.12.1', 'cipher-companion-d', 'expediente');

insert into public.vault_documents (traveler_id, kind, ciphertext)
values
  ('a1111111-1111-1111-1111-111111111111', 'passport_fields', 'vault-owner-a'),
  ('d1111111-1111-1111-1111-111111111111', 'passport_fields', 'vault-companion-d');

insert into public.agencies (id, name, rnt_number, referral_code) values
  ('a4444444-4444-4444-4444-444444444444', 'Agency A', '111111', 'AGENCIAA'),
  ('b4444444-4444-4444-4444-444444444444', 'Agency B', '222222', 'AGENCIAB');

insert into public.agency_members (agency_id, user_id, role) values
  ('a4444444-4444-4444-4444-444444444444', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'owner'),
  ('b4444444-4444-4444-4444-444444444444', 'ffffffff-ffff-ffff-ffff-ffffffffffff', 'owner');

update public.travel_groups
set agency_id = 'a4444444-4444-4444-4444-444444444444', attributed_at = now()
where id = 'a2222222-2222-2222-2222-222222222222';

select ok(
  (select coalesce(reloptions, '{}') @> array['security_invoker=true'] from pg_class where relname = 'group_progress'),
  'group_progress uses security_invoker'
);
select ok(
  (select coalesce(reloptions, '{}') @> array['security_invoker=true'] from pg_class where relname = 'group_member_progress'),
  'group_member_progress uses security_invoker'
);
select ok(
  (select coalesce(reloptions, '{}') @> array['security_invoker=true'] from pg_class where relname = 'agency_client_progress'),
  'agency_client_progress uses security_invoker'
);
select ok(
  has_table_privilege('authenticated', 'public.group_progress', 'SELECT')
  and has_table_privilege('authenticated', 'public.group_member_progress', 'SELECT')
  and has_table_privilege('authenticated', 'public.agency_client_progress', 'SELECT'),
  'authenticated keeps SELECT on the progress views'
);
select ok(
  has_function_privilege('authenticated', 'public.group_progress_rows()', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.group_member_progress_rows()', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.agency_client_progress_rows()', 'EXECUTE'),
  'authenticated keeps EXECUTE on the functions required by the views'
);
select ok(
  not has_table_privilege('anon', 'public.group_progress', 'SELECT')
  and not has_table_privilege('anon', 'public.group_member_progress', 'SELECT')
  and not has_table_privilege('anon', 'public.agency_client_progress', 'SELECT'),
  'anon still has no SELECT on the progress views'
);

-- Anonymous guest B keeps access to guest B rows only.
select set_config('request.jwt.claim.sub', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claims', '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","role":"authenticated","is_anonymous":true}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.applications where id = 'b3333333-3333-3333-3333-333333333333'),
  1,
  'anonymous guest can read their own application'
);
select is(
  (select count(*)::int from public.applications where id = 'a3333333-3333-3333-3333-333333333333'),
  0,
  'anonymous guest cannot read another user application'
);
select is(
  (select count(*)::int from public.travel_groups where id = 'a2222222-2222-2222-2222-222222222222'),
  0,
  'anonymous guest cannot read another user group'
);
select is(
  (select count(*)::int from public.group_progress where group_id = 'b2222222-2222-2222-2222-222222222222'),
  1,
  'anonymous guest owner can read progress for their own group'
);
select is(
  (select count(*)::int from public.group_progress where group_id <> 'b2222222-2222-2222-2222-222222222222'),
  0,
  'anonymous guest cannot read another group progress'
);
select is(
  (select count(*)::int from public.agency_client_progress),
  0,
  'anonymous guest who is not an agency member cannot read agency progress'
);

-- Unrelated permanent user C.
reset role;
select set_config('request.jwt.claim.sub', 'cccccccc-cccc-cccc-cccc-cccccccccccc', true);
select set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.applications where id <> 'c3333333-3333-3333-3333-333333333333'),
  0,
  'unrelated user cannot read other applications'
);
select is(
  (select count(*)::int from public.travelers where owner_id <> 'cccccccc-cccc-cccc-cccc-cccccccccccc'),
  0,
  'unrelated user cannot read other travelers'
);
select is(
  (select count(*)::int from public.group_progress where group_id <> 'c2222222-2222-2222-2222-222222222222'),
  0,
  'unrelated user cannot read other group progress'
);
select is(
  (select count(*)::int from public.group_member_progress where group_id <> 'c2222222-2222-2222-2222-222222222222'),
  0,
  'unrelated user cannot read other group member progress'
);
select throws_ok(
  $$select count(*) from public.vault_documents$$,
  '42501',
  null,
  'unrelated user cannot read vault documents'
);
select is(
  (select count(*)::int from public.agency_client_progress),
  0,
  'unrelated user cannot read agency client progress'
);

-- Group owner A keeps privacy-isolated companion progress.
reset role;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.applications where id = 'a3333333-3333-3333-3333-333333333333'),
  1,
  'group owner can read their own application'
);
select is(
  (select count(*)::int from public.applications where id = 'd3333333-3333-3333-3333-333333333333'),
  0,
  'group owner cannot read the adult companion application'
);
select is(
  (select count(*)::int from public.group_progress where group_id = 'a2222222-2222-2222-2222-222222222222'),
  2,
  'group owner can read progress for members of their own group'
);
select is(
  (select count(*)::int from public.group_member_progress where traveler_id = 'd1111111-1111-1111-1111-111111111111'),
  1,
  'group owner can read privacy-isolated companion progress'
);
select is(
  (select count(*)::int from public.group_progress where group_id = 'c2222222-2222-2222-2222-222222222222'),
  0,
  'group owner cannot read another group progress'
);

-- Adult companion D.
reset role;
select set_config('request.jwt.claim.sub', 'dddddddd-dddd-dddd-dddd-dddddddddddd', true);
select set_config('request.jwt.claims', '{"sub":"dddddddd-dddd-dddd-dddd-dddddddddddd","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.applications where id = 'd3333333-3333-3333-3333-333333333333'),
  1,
  'adult companion can read their own application'
);
select is(
  (select count(*)::int from public.applications where id = 'a3333333-3333-3333-3333-333333333333'),
  0,
  'adult companion cannot read the group owner application'
);
select is(
  (select count(*)::int from public.group_member_progress where group_id = 'a2222222-2222-2222-2222-222222222222'),
  2,
  'adult companion can read privacy-isolated progress for their group'
);

-- Agency A member.
reset role;
select set_config('request.jwt.claim.sub', 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', true);
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.agencies where id = 'a4444444-4444-4444-4444-444444444444'),
  1,
  'agency A member can read agency A'
);
select is(
  (select count(*)::int from public.agency_client_progress where agency_id = 'a4444444-4444-4444-4444-444444444444'),
  1,
  'agency A member can read attributed zero-PII progress'
);
select is(
  (select count(*)::int from public.applications),
  0,
  'agency member cannot read traveler applications'
);

-- Agency B member.
reset role;
select set_config('request.jwt.claim.sub', 'ffffffff-ffff-ffff-ffff-ffffffffffff', true);
select set_config('request.jwt.claims', '{"sub":"ffffffff-ffff-ffff-ffff-ffffffffffff","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.agency_client_progress where agency_id = 'a4444444-4444-4444-4444-444444444444'),
  0,
  'agency B member cannot read agency A client progress'
);
select is(
  (select count(*)::int from public.agencies where id = 'a4444444-4444-4444-4444-444444444444'),
  0,
  'agency B member cannot read agency A'
);

-- Signed-out anon role.
reset role;
set local role anon;
select throws_ok(
  $$select count(*) from public.applications$$,
  '42501',
  null,
  'anon role without a session cannot read applications'
);
select throws_ok(
  $$select count(*) from public.group_progress$$,
  '42501',
  null,
  'anon role without a session cannot read group progress'
);

reset role;
select * from finish();
rollback;
