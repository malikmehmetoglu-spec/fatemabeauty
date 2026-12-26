-- 0224: Add two new skin glow sessions:
-- 1) جلسة نضارة وتنظيف عميق (glow-deep-clean) — 4600 SYP
-- 2) جلسة نضارة مكثّفة (glow-intensive) — 4500 SYP

insert into public.services (
  key, name, short_name, description, price, price_from, minutes,
  room_id, device_id, bookable_online, active, sort, is_consultation,
  category_id, price_currency, is_online, link_price, last_start
)
select
  v.key, v.name, v.short_name, '', v.price, false, v.minutes,
  s.room_id, null, true, true, v.sort, false,
  'skin', 'SYP', false, null, null
from (
  values
    ('glow-deep-clean', 'جلسة نضارة وتنظيف عميق', 'نضارة وتنظيف عميق', 4600, 60, 12),
    ('glow-intensive',  'جلسة نضارة مكثّفة',      'نضارة مكثّفة',      4500, 45, 13)
) as v(key, name, short_name, price, minutes, sort)
cross join (
  select room_id from public.services where key = 'glow' limit 1
) s
on conflict (key) do update set
  name            = excluded.name,
  short_name      = excluded.short_name,
  price           = excluded.price,
  minutes         = excluded.minutes,
  sort            = excluded.sort,
  active          = true,
  bookable_online = true,
  category_id     = 'skin',
  price_currency  = 'SYP';

-- Assign the same specialists who perform 'glow' to both new sessions
insert into public.staff_services (staff_id, service_key)
select ss.staff_id, v.service_key
from public.staff_services ss
cross join (
  values ('glow-deep-clean'), ('glow-intensive')
) as v(service_key)
where ss.service_key = 'glow'
on conflict do nothing;
