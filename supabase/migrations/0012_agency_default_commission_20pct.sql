-- Raise the default B2B2C agency commission from 15% (1500 bps) to 20% (2000 bps).
-- Do not edit migrations 0001 through 0011.
-- commission_rate_bps stays configurable per agency; the 500-4000 check remains.

alter table public.agencies
  alter column commission_rate_bps set default 2000;

-- record_agency_commission_on_order_paid() reads agencies.commission_rate_bps and
-- does not hardcode 1500, so the trigger function is left unchanged.

-- Agencies still on the previous 15% default move to 20%. Custom rates stay as stored.
update public.agencies
set commission_rate_bps = 2000
where commission_rate_bps = 1500;
