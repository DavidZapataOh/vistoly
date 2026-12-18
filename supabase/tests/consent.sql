-- pgTAP · consent hash chain, separate purposes, and vault_documents RLS (U12)
-- Run with: supabase test db   or   psql -f supabase/tests/consent.sql

begin;
set search_path = public, extensions, auth;
select plan(19);

insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_anonymous)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), false),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), false);

insert into public.profiles (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a@example.test'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'b@example.test')
on conflict (id) do nothing;

insert into public.travelers (id, owner_id) values
  ('a1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');

-- Hash chain integrity: first row prev_hash is null, hash matches canonical payload.
insert into public.consent_logs (subject_id, purpose, channel, text_version, granted, ip_hash, hash)
values (
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'datos_personales',
  'web',
  '2026-12-18.personal.v1',
  true,
  null,
  'pending'
);

select is(
  (select prev_hash from public.consent_logs where subject_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa' and purpose = 'datos_personales'),
  null,
  'first consent row starts the chain with a null prev_hash'
);

select is(
  (
    select hash = encode(
      extensions.digest(
        concat_ws(
          '|',
          coalesce(prev_hash, ''),
          subject_id::text,
          purpose,
          channel,
          text_version,
          case when granted then 'true' else 'false' end,
          coalesce(ip_hash, ''),
          created_at::text
        ),
        'sha256'
      ),
      'hex'
    )
    from public.consent_logs
    where subject_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
      and purpose = 'datos_personales'
  ),
  true,
  'first consent hash matches the canonical SHA-256 payload'
);

insert into public.consent_logs (subject_id, purpose, channel, text_version, granted, ip_hash, hash)
values (
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'datos_sensibles',
  'web',
  '2026-12-18.sensitive.v1',
  true,
  null,
  'pending'
);

select is(
  (
    select c2.prev_hash = c1.hash
    from public.consent_logs c1
    join public.consent_logs c2
      on c2.subject_id = c1.subject_id
    where c1.purpose = 'datos_personales'
      and c2.purpose = 'datos_sensibles'
      and c1.subject_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  ),
  true,
  'second consent row chains to the previous hash'
);

select is(
  (
    select hash = encode(
      extensions.digest(
        concat_ws(
          '|',
          coalesce(prev_hash, ''),
          subject_id::text,
          purpose,
          channel,
          text_version,
          case when granted then 'true' else 'false' end,
          coalesce(ip_hash, ''),
          created_at::text
        ),
        'sha256'
      ),
      'hex'
    )
    from public.consent_logs
    where subject_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
      and purpose = 'datos_sensibles'
  ),
  true,
  'sensitive consent hash stays on the same chain payload'
);

-- Concurrent insert serialization: advisory lock is taken per subject.
select ok(
  (
    select prosecdef is not null
    from pg_proc
    where proname = 'enforce_consent_logs_chain'
  ),
  'consent chain trigger function exists'
);

select ok(
  (
    select pg_get_functiondef(p.oid) like '%pg_advisory_xact_lock%'
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'enforce_consent_logs_chain'
  ),
  'concurrent consent inserts serialize on a per-subject advisory lock'
);

-- Separate purposes: personal grant does not write sensitive consent.
insert into public.consent_logs (subject_id, purpose, channel, text_version, granted, hash)
values (
  'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',
  'datos_personales',
  'web',
  '2026-12-18.personal.v1',
  true,
  'pending'
);

select is(
  (
    select count(*)::int
    from public.consent_logs
    where subject_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
      and purpose = 'datos_sensibles'
  ),
  0,
  'granting datos_personales does not create a datos_sensibles row'
);

select is(
  (
    select granted
    from public.consent_logs
    where subject_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
      and purpose = 'datos_sensibles'
    order by created_at desc, id desc
    limit 1
  ),
  true,
  'datos_sensibles is stored as its own purpose'
);

insert into public.consent_logs (subject_id, purpose, channel, text_version, granted, hash, traveler_id)
values (
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'menor_representado',
  'web',
  '2026-12-18.minor.v1',
  true,
  'pending',
  'a1111111-1111-1111-1111-111111111111'
);

select is(
  (
    select traveler_id
    from public.consent_logs
    where purpose = 'menor_representado'
      and subject_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  ),
  'a1111111-1111-1111-1111-111111111111'::uuid,
  'guardian representation consent can reference the minor traveler'
);

select throws_ok(
  $$update public.consent_logs set granted = false where purpose = 'datos_sensibles'$$,
  '23000',
  null,
  'consent_logs remains append-only after the traveler_id column'
);

select lives_ok(
  $$delete from public.travelers where id = 'a1111111-1111-1111-1111-111111111111'$$,
  'deleting a traveler referenced by consent_logs succeeds'
);

select is(
  (
    select count(*)::int
    from public.consent_logs
    where purpose = 'menor_representado'
      and subject_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
      and traveler_id = 'a1111111-1111-1111-1111-111111111111'
  ),
  1,
  'consent_logs row remains after the referenced traveler is deleted'
);

select is(
  (
    select hash = encode(
      extensions.digest(
        concat_ws(
          '|',
          coalesce(prev_hash, ''),
          subject_id::text,
          purpose,
          channel,
          text_version,
          case when granted then 'true' else 'false' end,
          coalesce(ip_hash, ''),
          created_at::text
        ),
        'sha256'
      ),
      'hex'
    )
    from public.consent_logs
    where purpose = 'menor_representado'
      and subject_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  ),
  true,
  'consent hash stays intact after the referenced traveler is deleted'
);

insert into public.travelers (id, owner_id) values
  ('a1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');

-- vault_documents RLS denies anon / authenticated
insert into public.vault_documents (traveler_id, kind, ciphertext)
values ('a1111111-1111-1111-1111-111111111111', 'passport_fields', 'cipher-passport');

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated"}', true);
set local role authenticated;

select throws_ok(
  $$select count(*) from public.vault_documents$$,
  '42501',
  null,
  'authenticated cannot read vault_documents'
);

select throws_ok(
  $$insert into public.vault_documents (traveler_id, kind, ciphertext)
    values ('a1111111-1111-1111-1111-111111111111', 'mrz', 'cipher-mrz')$$,
  '42501',
  null,
  'authenticated cannot insert vault_documents'
);

reset role;
set local role anon;

select throws_ok(
  $$select count(*) from public.vault_documents$$,
  '42501',
  null,
  'anon cannot read vault_documents'
);

reset role;

select is(
  (select public from storage.buckets where id = 'vault'),
  false,
  'vault storage bucket is private'
);

select is(
  (
    select count(*)::int
    from pg_policies
    where schemaname = 'public'
      and tablename = 'vault_documents'
  ),
  0,
  'vault_documents has zero RLS policies for client roles'
);

select throws_ok(
  $$select public.transition_application_status(
      '00000000-0000-0000-0000-000000000000',
      'escaner',
      'aprobada'
    )$$,
  'P0002',
  null,
  'transition_application_status rejects a missing application'
);

select * from finish();
rollback;
