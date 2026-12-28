-- pgTAP · RLS y constraints de la Fase 1 (U3)
-- Ejecutar con: supabase test db   o   psql -f supabase/tests/rls_fase1.sql

begin;
set search_path = public, extensions, auth;
select plan(22);

-- Usuarios de prueba (auth.users). En local, supabase_admin puede insertar.
insert into auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, is_anonymous)
values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), true),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), true),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c@example.test', crypt('x', gen_salt('bf')), now(), '{"provider":"email","providers":["email"]}', '{}', now(), now(), false);

insert into public.profiles (id, email) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'a@example.test'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'b@example.test'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'c@example.test')
on conflict (id) do nothing;

insert into public.visa_schemas (id, version, destination, origin_packs, cards_json, rules_json)
values ('us-b1b2', '2026.12.1', 'US', array['co'], '[]'::jsonb, '[]'::jsonb);

insert into public.travelers (id, owner_id) values
  ('a1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('b1111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  ('c1111111-1111-1111-1111-111111111111', 'cccccccc-cccc-cccc-cccc-cccccccccccc');

insert into public.travel_groups (id, owner_id) values
  ('a2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  ('b2222222-2222-2222-2222-222222222222', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  ('c2222222-2222-2222-2222-222222222222', 'cccccccc-cccc-cccc-cccc-cccccccccccc');

insert into public.group_members (group_id, traveler_id, role) values
  ('a2222222-2222-2222-2222-222222222222', 'a1111111-1111-1111-1111-111111111111', 'titular'),
  ('b2222222-2222-2222-2222-222222222222', 'b1111111-1111-1111-1111-111111111111', 'titular'),
  ('c2222222-2222-2222-2222-222222222222', 'c1111111-1111-1111-1111-111111111111', 'titular');

insert into public.applications (id, traveler_id, group_id, schema_id, schema_version, answers_enc, status)
values
  ('a3333333-3333-3333-3333-333333333333', 'a1111111-1111-1111-1111-111111111111', 'a2222222-2222-2222-2222-222222222222', 'us-b1b2', '2026.12.1', 'cipher-a', 'escaner'),
  ('b3333333-3333-3333-3333-333333333333', 'b1111111-1111-1111-1111-111111111111', 'b2222222-2222-2222-2222-222222222222', 'us-b1b2', '2026.12.1', 'cipher-b', 'escaner'),
  ('c3333333-3333-3333-3333-333333333333', 'c1111111-1111-1111-1111-111111111111', 'c2222222-2222-2222-2222-222222222222', 'us-b1b2', '2026.12.1', 'cipher-c', 'escaner');

-- 1. Sesión anónima A no lee la aplicación de B
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated","is_anonymous":true}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.applications where id = 'b3333333-3333-3333-3333-333333333333'),
  0,
  'sesión anónima A no puede leer la aplicación de la sesión B'
);

select is(
  (select count(*)::int from public.applications where id = 'a3333333-3333-3333-3333-333333333333'),
  1,
  'sesión anónima A sí lee su propia aplicación'
);

-- 2. Usuario autenticado C no lee filas de otro titular
reset role;
select set_config('request.jwt.claim.sub', 'cccccccc-cccc-cccc-cccc-cccccccccccc', true);
select set_config('request.jwt.claims', '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","role":"authenticated","is_anonymous":false}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.travelers where owner_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  0,
  'usuario autenticado no puede leer viajeros de otro titular'
);

select is(
  (select count(*)::int from public.travel_groups where owner_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'),
  0,
  'usuario autenticado no puede leer grupos de otro titular'
);

select is(
  (select count(*)::int from public.applications where id = 'a3333333-3333-3333-3333-333333333333'),
  0,
  'usuario autenticado no puede leer aplicaciones de otro titular'
);

-- 3. Bandera IA sin citation falla por CHECK
reset role;
select throws_ok(
  $$insert into public.coherence_flags (application_id, source, severity, axis, citation)
    values ('a3333333-3333-3333-3333-333333333333', 'ia', 'roja', 'coherencia', null)$$,
  '23514',
  null,
  'insertar bandera source=ia sin citation falla por CHECK'
);

select lives_ok(
  $$insert into public.coherence_flags (application_id, source, severity, axis, citation)
    values ('a3333333-3333-3333-3333-333333333333', 'regla', 'roja', 'coherencia', null)$$,
  'bandera de regla sin citation sí se permite'
);

-- 4. Eventos de pago duplicados
select lives_ok(
  $$insert into public.payment_events (provider_tx_id, status, checksum)
    values ('tx-1', 'APPROVED', 'abc')$$,
  'primer evento de pago se inserta'
);

select throws_ok(
  $$insert into public.payment_events (provider_tx_id, status, checksum)
    values ('tx-1', 'APPROVED', 'abc')$$,
  '23505',
  null,
  'evento de pago duplicado (provider_tx_id, status, checksum) falla por único'
);

-- 5. consent_logs append-only
insert into public.consent_logs (subject_id, purpose, channel, text_version, granted, prev_hash, hash)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'datos_personales', 'web', 'v1', true, 'genesis', 'hash-1');

select throws_ok(
  $$update public.consent_logs set granted = false where subject_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$,
  '23000',
  null,
  'UPDATE sobre consent_logs es rechazado'
);

select throws_ok(
  $$delete from public.consent_logs where subject_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$,
  '23000',
  null,
  'DELETE sobre consent_logs es rechazado'
);

-- Aislamiento extra: A no muta filas de B
reset role;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated","is_anonymous":true}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.orders),
  0,
  'sin pedidos propios, A no ve pedidos ajenos'
);

reset role;
insert into public.orders (group_id, kind, amount_cop, people_count, reference, status)
values ('b2222222-2222-2222-2222-222222222222', 'ds160', 199000, 1, 'ref-b', 'pendiente');

select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated","is_anonymous":true}', true);
set local role authenticated;

select is(
  (select count(*)::int from public.orders where reference = 'ref-b'),
  0,
  'A no puede leer el pedido del grupo de B'
);

-- anon sin sesión no tiene GRANT ni filas
reset role;
set local role anon;
select throws_ok(
  $$select count(*) from public.applications$$,
  '42501',
  null,
  'rol anon sin sesión no puede leer aplicaciones'
);

-- máximo 6 miembros
reset role;
select throws_ok(
  $$
  insert into public.travelers (id, owner_id)
  select gen_random_uuid(), 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
  from generate_series(1, 6);
  insert into public.group_members (group_id, traveler_id, role)
  select 'a2222222-2222-2222-2222-222222222222', t.id, 'acompanante'
  from public.travelers t
  where t.owner_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
    and t.id <> 'a1111111-1111-1111-1111-111111111111'
  $$,
  '23514',
  null,
  'un grupo rechaza un séptimo miembro'
);

-- payment_events invisible al cliente
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa","role":"authenticated","is_anonymous":true}', true);
set local role authenticated;
select throws_ok(
  $$select count(*) from public.payment_events$$,
  '42501',
  null,
  'el cliente no lee payment_events'
);

-- El cliente no puede marcar un segundo intento ni una negación
select throws_ok(
  $$update public.applications set status = 'negada_214b' where id = 'a3333333-3333-3333-3333-333333333333'$$,
  '42501',
  null,
  'authenticated no puede poner status = negada_214b'
);

select throws_ok(
  $$update public.applications set is_second_attempt = true where id = 'a3333333-3333-3333-3333-333333333333'$$,
  '42501',
  null,
  'authenticated no puede poner is_second_attempt = true'
);

select throws_ok(
  $$update public.applications set previous_application_id = 'a3333333-3333-3333-3333-333333333333' where id = 'a3333333-3333-3333-3333-333333333333'$$,
  '42501',
  null,
  'authenticated no puede poner previous_application_id'
);

select throws_ok(
  $$insert into public.consent_logs (subject_id, purpose, channel, text_version, granted, hash)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'datos_personales', 'web', 'v1', true, 'hash-client')$$,
  '42501',
  null,
  'authenticated no puede insertar en consent_logs'
);

reset role;
select throws_ok(
  $$insert into public.coherence_flags (application_id, source, severity, axis, citation)
    values ('a3333333-3333-3333-3333-333333333333', 'ia', 'roja', 'coherencia', '   ')$$,
  '23514',
  null,
  'bandera IA con citation en blanco falla por CHECK'
);

select throws_ok(
  $$insert into public.applications (
      traveler_id, group_id, schema_id, schema_version, status, is_second_attempt, previous_application_id
    ) values (
      'a1111111-1111-1111-1111-111111111111',
      'a2222222-2222-2222-2222-222222222222',
      'us-b1b2',
      '2026.12.1',
      'segundo_intento',
      true,
      'a3333333-3333-3333-3333-333333333333'
    )$$,
  '23514',
  null,
  'segundo intento exige que la solicitud anterior esté negada por 214(b)'
);

select * from finish();
rollback;
