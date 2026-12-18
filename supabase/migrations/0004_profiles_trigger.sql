-- Auto-create a public.profiles row for every new auth user, including
-- anonymous sessions, so travel_groups and travelers foreign keys never fail.
-- Also compute the consent_logs hash inside the chain trigger so concurrent
-- inserts cannot persist a hash that does not match the serialized prev_hash.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email)
  values (new.id, new.email)
  on conflict (id) do update
    set email = coalesce(excluded.email, public.profiles.email);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

revoke all on function public.handle_new_user() from public, anon, authenticated;

-- Keep prev_hash assignment and write the SHA-256 hash from the locked chain.
create or replace function public.enforce_consent_logs_chain()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  latest_hash text;
  payload text;
begin
  perform pg_advisory_xact_lock(hashtext(new.subject_id::text));

  new.created_at := now();

  select c.hash into latest_hash
  from public.consent_logs c
  where c.subject_id = new.subject_id
  order by c.created_at desc, c.id desc
  limit 1;

  new.prev_hash := latest_hash;

  payload := concat_ws(
    '|',
    coalesce(new.prev_hash, ''),
    new.subject_id::text,
    new.purpose,
    new.channel,
    new.text_version,
    case when new.granted then 'true' else 'false' end,
    coalesce(new.ip_hash, ''),
    new.created_at::text
  );

  new.hash := encode(extensions.digest(payload, 'sha256'), 'hex');
  return new;
end;
$$;

revoke all on function public.enforce_consent_logs_chain() from public, anon, authenticated;
