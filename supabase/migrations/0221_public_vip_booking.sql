-- 0221: Public VIP booking on book.fatema.beauty (`public_slots_vip` and `public_book_vip`).
-- Unlocks the daily VIP room reserve (app.reserve_cap = '') and snapshots the VIP price (×1.7, ceil to 5 SYP)
-- with appointments.vip = true.

create or replace function public.public_slots_vip(
  p_day date,
  p_service text,
  p_specialist uuid default null::uuid,
  p_level uuid default null::uuid
)
 returns table(starts_at timestamp with time zone, available boolean)
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  svc public.services;
  l public.service_levels;
begin
  perform set_config('app.reserve_cap', '', true);

  if p_service = 'lash-lift' then
    return query
    select
      gs as starts_at,
      (
        gs > now()
        and (gs::date - (now() at time zone 'Asia/Damascus')::date) <= 30
        and extract(dow from p_day)::int <> 5
        and coalesce((select ok from private.pick_staff_m('lash-lift', gs, null, true, 60)), false)
      ) as available
    from generate_series(
      (p_day::text || ' 12:00:00')::timestamp at time zone 'Asia/Damascus',
      (p_day::text || ' 15:00:00')::timestamp at time zone 'Asia/Damascus',
      interval '1 hour'
    ) as gs;
    return;
  end if;

  svc := private.pub_session_service(p_service);
  if svc.is_consultation and (p_day = date '2027-01-04' or (p_day >= date '2026-12-09' and extract(dow from p_day) = 6)) then
    return;
  end if;

  l := private.pub_link_level(p_service, p_level);
  if svc.is_consultation and coalesce(l.minutes, svc.minutes) <= 15 then
    return query
    select
      g.starts_at + make_interval(mins => m) as starts_at,
      coalesce((select ok from private.pick_staff_m(p_service, g.starts_at + make_interval(mins => m), null, true, coalesce(l.minutes, svc.minutes))), false) as available
    from private.slot_grid_m(p_day, p_service, null, true, l.minutes) g
    cross join generate_series(0, 45, 15) as m
    where svc.last_start is null
       or ((g.starts_at + make_interval(mins => m)) at time zone 'Asia/Damascus')::time <= svc.last_start
    order by 1;
  else
    return query select * from private.slot_grid_m(p_day, p_service, null, true, l.minutes);
  end if;
end;
$function$;

grant execute on function public.public_slots_vip(date, text, uuid, uuid) to anon, authenticated;

create or replace function public.public_book_vip(
  p_service text,
  p_starts timestamp with time zone,
  p_specialist uuid,
  p_name text,
  p_phone text,
  p_note text default null::text,
  p_level uuid default null::uuid
)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  svc public.services;
  nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  ph text;
  pid uuid;
  old_name text;
  r record;
  ends timestamptz;
  rec public.appointments;
  sp_name text;
  nt text := nullif(btrim(coalesce(p_note, '')), '');
  lvl public.service_levels;
  v_min int;
  v_base int;
  v_price int;
  chosen_start timestamptz := p_starts;
  m_off int;
  v_today date := (now() AT TIME ZONE 'Asia/Damascus')::date;
begin
  if char_length(nm) < 2 or char_length(nm) > 60 then raise exception 'bad_name'; end if;
  digits := regexp_replace(digits, '^(00963|963|0)', '');
  if digits !~ '^9[0-9]{8}$' then raise exception 'bad_phone'; end if;
  ph := '+963' || digits;
  if char_length(coalesce(p_note, '')) > 300 then raise exception 'bad_note'; end if;

  svc := private.pub_session_service(p_service);
  if svc.is_consultation and v_today between date '2026-12-06' and date '2026-12-08' then
    raise exception 'bad_service';
  end if;

  lvl := private.pub_link_level(svc.key, p_level);
  v_min := coalesce(lvl.minutes, svc.minutes);
  v_base := case
    when svc.link_price is not null then svc.link_price::int
    when lvl.id is null then coalesce(public.service_price_syp(svc.key), 0)
    else private.level_price_syp(lvl)
  end;
  -- VIP price = base price × 1.7 rounded up to nearest 5 SYP (same rule as private.vip_price)
  v_price := (ceil(v_base * private.vip_factor() / 5.0) * 5)::int;

  if p_starts is null or p_starts <= now() then raise exception 'past'; end if;
  if p_starts > now() + interval '95 days' then raise exception 'too_far'; end if;
  if not private.pub_in_hours(p_starts, v_min) then raise exception 'closed'; end if;

  perform pg_advisory_xact_lock(hashtext('book-appointments'));

  -- VIP unlocks the daily room reserve (app.reserve_cap = '')
  perform set_config('app.reserve_cap', '', true);
  if svc.is_consultation and v_min <= 15 then
    r := null;
    foreach m_off in array array[0, 15, 30, 45] loop
      select * into r from private.pick_staff_m(p_service, p_starts + make_interval(mins => m_off), null, true, v_min);
      if r.ok then
        chosen_start := p_starts + make_interval(mins => m_off);
        exit;
      end if;
    end loop;
  else
    select * into r from private.pick_staff_m(p_service, p_starts, null, true, v_min);
  end if;
  if not coalesce(r.ok, false) then raise exception 'taken'; end if;

  ends := chosen_start + make_interval(mins => v_min);

  select id, name into pid, old_name from public.patients where phone = ph order by created_at limit 1;
  if pid is not null then
    if exists (select 1 from public.appointments a
               left join public.services s on s.key = a.service_key
               where a.patient_id = pid and a.status in ('pending', 'confirmed', 'checked_in', 'in_session')
                 and a.starts_at < ends and a.starts_at + make_interval(mins => a.minutes) > chosen_start
                 and (
                   a.service_key = svc.key
                   or (svc.category_id is not null and s.category_id = svc.category_id)
                 )) then
      raise exception 'overlap';
    end if;
    if (select count(*) from public.appointments a
        where a.patient_id = pid and a.status in ('pending', 'confirmed') and a.starts_at > now()) >= 6 then
      raise exception 'limit';
    end if;
  end if;

  if pid is null then
    insert into public.patients (name, phone, source) values (nm, ph, 'public') returning id into pid;
  elsif coalesce(btrim(old_name), '') = '' then
    update public.patients set name = nm where id = pid;
  elsif lower(btrim(old_name)) <> lower(nm) then
    nt := 'الاسم في رابط الحجز: ' || nm || coalesce(' — ' || nt, '');
  end if;

  insert into public.appointments (
    patient_id, service_key, specialist_id, room_id, starts_at, minutes, status, price, source, note, level_id, vip
  ) values (
    pid, svc.key, case when svc.is_consultation then r.sp end, svc.room_id, chosen_start, v_min, 'confirmed', v_price, 'public', nt, lvl.id, true
  ) returning * into rec;

  perform private.pub_booking_sms(rec.id);

  select name into sp_name from public.staff where id = rec.specialist_id;
  return jsonb_build_object(
    'starts_at', rec.starts_at,
    'minutes', rec.minutes,
    'service', svc.name,
    'specialist', sp_name,
    'phone', ph,
    'level', lvl.name,
    'price', rec.price,
    'consult', svc.is_consultation,
    'status', rec.status,
    'vip', true
  );
end $function$;

grant execute on function public.public_book_vip(text, timestamp with time zone, uuid, text, text, text, uuid) to anon, authenticated;
