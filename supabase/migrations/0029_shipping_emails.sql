-- The shipping email (2026-12-26): Printful does not write to our customers, so order-watchdog does,
-- once per package. See _shared/shippingEmail.ts.
--
-- shipping_emailed: the packages already written about, by shipmentKey() (tracking number, else
-- link, else ship time). shipping_email_tries: attempts so far. It only ever goes up, which is what
-- lets a run claim a package before writing without two runs both doing it.
alter table public.orders add column if not exists shipping_emailed text[] not null default '{}';
alter table public.orders add column if not exists shipping_email_tries integer not null default 0;

-- Everything shipped before this existed counts as written about: nobody hears about an old package.
update public.orders
set shipping_emailed = array(
  select coalesce(s ->> 'tracking_number', s ->> 'tracking_url', s ->> 'shipped_at')
  from jsonb_array_elements(shipments) s
  where coalesce(s ->> 'tracking_number', s ->> 'tracking_url', s ->> 'shipped_at') is not null
)
where jsonb_typeof(shipments) = 'array';
