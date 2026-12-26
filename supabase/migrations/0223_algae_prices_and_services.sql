-- 0223: Update algae peeling ('تقشير الطحالب') prices (normal & intensive) and add new areas:
-- العضدين (algae-upper-arms), الساعدين (algae-forearms), وجه القدم (algae-feet)

-- 1. Insert the 3 new algae services (service_levels_sync trigger auto-seeds levels 1..3)
insert into public.services (
  key, name, short_name, description, price, price_from, minutes,
  room_id, device_id, bookable_online, active, sort, is_consultation,
  category_id, price_currency, is_online, link_price, last_start
)
select
  v.key, v.name, v.name, '', v.price, false, v.minutes,
  s.room_id, null, true, true, v.sort, false,
  'algae', 'SYP', false, null, null
from (
  values
    ('algae-upper-arms', 'تقشير العضدين',   6800, 45, 4),
    ('algae-forearms',   'تقشير الساعدين',  3400, 30, 5),
    ('algae-feet',       'تقشير وجه القدم', 3400, 30, 7)
) as v(key, name, price, minutes, sort)
cross join (
  select room_id from public.services where key = 'algae-face' limit 1
) s
on conflict (key) do update set
  name            = excluded.name,
  short_name      = excluded.short_name,
  price           = excluded.price,
  minutes         = excluded.minutes,
  sort            = excluded.sort,
  active          = true,
  bookable_online = true,
  category_id     = 'algae',
  price_currency  = 'SYP';

-- 2. Update base (normal / level 1) prices & sort order for all 10 algae services
-- (service_levels_sync automatically syncs level 1 price & minutes from public.services)
update public.services as s
set price = v.price,
    sort  = v.sort,
    active = true,
    bookable_online = true
from (
  values
    ('algae-face',       4000, 1),
    ('algae-back',       6000, 2),
    ('algae-legs',       6800, 3),
    ('algae-upper-arms', 6800, 4),
    ('algae-forearms',   3400, 5),
    ('algae-elbows',     3400, 6),
    ('algae-feet',       3400, 7),
    ('algae-knees',      3400, 8),
    ('algae-hands',      3400, 9),
    ('algae-underarm',   3400, 10)
) as v(key, price, sort)
where s.key = v.key;

-- 3. Update level 1 (عادية) and level 2 (مكثّفة) prices explicitly in service_levels
update public.service_levels as l
set price  = v.normal_price,
    active = true
from (
  values
    ('algae-face',       4000),
    ('algae-back',       6000),
    ('algae-legs',       6800),
    ('algae-upper-arms', 6800),
    ('algae-forearms',   3400),
    ('algae-elbows',     3400),
    ('algae-feet',       3400),
    ('algae-knees',      3400),
    ('algae-hands',      3400),
    ('algae-underarm',   3400)
) as v(service_key, normal_price)
where l.service_key = v.service_key
  and l.level = 1;

update public.service_levels as l
set price  = v.intensive_price,
    active = true
from (
  values
    ('algae-face',       6900),
    ('algae-back',       9000),
    ('algae-legs',       9000),
    ('algae-upper-arms', 9000),
    ('algae-forearms',   6800),
    ('algae-elbows',     6800),
    ('algae-feet',       6800),
    ('algae-knees',      6800),
    ('algae-hands',      6800),
    ('algae-underarm',   6800)
) as v(service_key, intensive_price)
where l.service_key = v.service_key
  and l.level = 2;

-- 4. Assign the same specialists who perform algae-face to the 3 new algae services
insert into public.staff_services (staff_id, service_key)
select ss.staff_id, v.service_key
from public.staff_services ss
cross join (
  values ('algae-upper-arms'), ('algae-forearms'), ('algae-feet')
) as v(service_key)
where ss.service_key = 'algae-face'
on conflict do nothing;
