-- Production AIS proxy connectivity probes. One sanitized row per Vercel
-- deployment. Do not edit migrations 0001 through 0012.

create table public.ais_proxy_probes (
  deployment_id text primary key,
  claimed_at timestamptz not null default now(),
  completed_at timestamptz,
  ok boolean,
  proxy_configured boolean,
  http_status integer,
  csrf_present boolean,
  sign_in_form_present boolean,
  cloudflare_interstitial boolean,
  latency_ms integer,
  error_code text,
  constraint ais_proxy_probes_deployment_id_present check (char_length(btrim(deployment_id)) > 0),
  constraint ais_proxy_probes_http_status_range check (
    http_status is null or (http_status >= 100 and http_status <= 599)
  ),
  constraint ais_proxy_probes_latency_non_negative check (
    latency_ms is null or latency_ms >= 0
  )
);

alter table public.ais_proxy_probes enable row level security;
alter table public.ais_proxy_probes force row level security;

revoke all on table public.ais_proxy_probes from public, anon, authenticated;
grant all on table public.ais_proxy_probes to service_role;
