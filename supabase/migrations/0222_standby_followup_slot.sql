-- 0222: Add a 5th "موعد انتظار" (standby/queue) slot per hour exclusively for 'follow-up' (مراجعة)
-- when all 4 regular 15-min slots (:00, :15, :30, :45) in that hour are already booked.
-- Placed at :50 (10-min duration -> ends at :00, never overlapping the next hour) and flagged with
-- appointments.is_waitlist_slot = true. At most 1 standby follow-up per hour.

alter table public.appointments
  add column if not exists is_waitlist_slot boolean not null default false;

create or replace function private.standby_followup_available(p_hour_start timestamptz)
 returns boolean
 language plpgsql
 stable
 security definer
 set search_path to ''
as $function$
declare
  v_consultant uuid;
  v_slot50 timestamptz := p_hour_start + interval '50 minutes';
  v_local timestamp := v_slot50 at time zone 'Asia/Damascus';
  v_last time;
begin
  -- Must be in the future and within horizon, not Friday/Tuesday/closed
  if v_slot50 <= now() then return false; end if;
  if (v_local::date - (now() at time zone 'Asia/Damascus')::date) > 30 then return false; end if;
  if extract(dow from v_local)::int in (2, 5, 6) then return false; end if;
  if v_local::date = date '2027-01-04' then return false; end if;

  select last_start into v_last from public.services where key = 'follow-up';
  if v_last is not null and v_local::time > v_last then return false; end if;

  select id into v_consultant from public.staff where active and is_consultant order by created_at limit 1;
  if v_consultant is null then return false; end if;

  -- Consultant must work during this hour
  if not private.staff_available(v_consultant, p_hour_start, p_hour_start + interval '60 minutes') then
    return false;
  end if;

  -- At most 1 standby follow-up per hour
  if exists (
    select 1 from public.appointments a
    where a.is_waitlist_slot = true
      and a.status in ('pending', 'confirmed', 'checked_in', 'in_session')
      and a.starts_at >= p_hour_start
      and a.starts_at < p_hour_start + interval '60 minutes'
  ) then
    return false;
  end if;

  -- Only offer the 5th standby slot when all 4 regular slots (:00, :15, :30, :45) in this hour are full
  if exists (
    select 1 from generate_series(0, 45, 15) m
    where coalesce((select ok from private.pick_staff_m('follow-up', p_hour_start + make_interval(mins => m), null, true, 10)), false)
  ) then
    return false;
  end if;

  return true;
end $function$;

-- Update public_slots_level to also emit the 5th :50 standby slot for 'follow-up' when an hour's 4 regular slots are full
create or replace function public.public_slots_level(p_day date, p_service text, p_specialist uuid DEFAULT NULL::uuid, p_level uuid DEFAULT NULL::uuid)
 RETURNS TABLE(starts_at timestamp with time zone, available boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  svc public.services;
  l public.service_levels;
begin
  if p_service = 'lash-lift' then
    perform set_config('app.reserve_cap', '1', true);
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
  perform set_config('app.reserve_cap', '1', true);
  if svc.is_consultation and coalesce(l.minutes, svc.minutes) <= 15 then
    return query
    with base as (
      select g.starts_at as hour_start
      from private.slot_grid_m(p_day, p_service, null, true, l.minutes) g
    ),
    regular as (
      select
        b.hour_start + make_interval(mins => m) as slot_at,
        coalesce((select ok from private.pick_staff_m(p_service, b.hour_start + make_interval(mins => m), null, true, coalesce(l.minutes, svc.minutes))), false) as avail
      from base b
      cross join generate_series(0, 45, 15) as m
      where svc.last_start is null
         or ((b.hour_start + make_interval(mins => m)) at time zone 'Asia/Damascus')::time <= svc.last_start
    ),
    standby as (
      select
        b.hour_start + interval '50 minutes' as slot_at,
        true as avail
      from base b
      where p_service = 'follow-up'
        and private.standby_followup_available(b.hour_start)
    )
    select r.slot_at as starts_at, r.avail as available
    from (select * from regular union all select * from standby) r
    order by 1;
  else
    return query select * from private.slot_grid_m(p_day, p_service, null, true, l.minutes);
  end if;
end;
$function$;

-- Update public_slots_vip with the exact same standby support for 'follow-up'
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
    with base as (
      select g.starts_at as hour_start
      from private.slot_grid_m(p_day, p_service, null, true, l.minutes) g
    ),
    regular as (
      select
        b.hour_start + make_interval(mins => m) as slot_at,
        coalesce((select ok from private.pick_staff_m(p_service, b.hour_start + make_interval(mins => m), null, true, coalesce(l.minutes, svc.minutes))), false) as avail
      from base b
      cross join generate_series(0, 45, 15) as m
      where svc.last_start is null
         or ((b.hour_start + make_interval(mins => m)) at time zone 'Asia/Damascus')::time <= svc.last_start
    ),
    standby as (
      select
        b.hour_start + interval '50 minutes' as slot_at,
        true as avail
      from base b
      where p_service = 'follow-up'
        and private.standby_followup_available(b.hour_start)
    )
    select r.slot_at as starts_at, r.avail as available
    from (select * from regular union all select * from standby) r
    order by 1;
  else
    return query select * from private.slot_grid_m(p_day, p_service, null, true, l.minutes);
  end if;
end;
$function$;

-- Update public_book_level to accept the 5th :50 standby slot for 'follow-up'
create or replace function public.public_book_level(
  p_service text,
  p_starts timestamp with time zone,
  p_specialist uuid,
  p_name text,
  p_phone text,
  p_note text DEFAULT NULL::text,
  p_level uuid DEFAULT NULL::uuid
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
  ph text; pid uuid; old_name text; r record;
  ends timestamptz; rec public.appointments; sp_name text;
  nt text := nullif(btrim(coalesce(p_note, '')), '');
  lvl public.service_levels; v_min int; v_price int;
  chosen_start timestamptz := p_starts; m_off int;
  v_today date := (now() AT TIME ZONE 'Asia/Damascus')::date;
  v_visit_day date;
  v_standby boolean := false;
  v_hour_start timestamptz;
  v_sp uuid;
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
  v_price := case when svc.link_price is not null then svc.link_price::int
                  when lvl.id is null then coalesce(public.service_price_syp(svc.key), 0) else private.level_price_syp(lvl) end;
  if p_starts is null or p_starts <= now() then raise exception 'past'; end if;
  if p_starts > now() + interval '95 days' then raise exception 'too_far'; end if;
  if not private.pub_in_hours(p_starts, v_min) then raise exception 'closed'; end if;

  perform pg_advisory_xact_lock(hashtext('book-appointments'));

  v_standby := (svc.key = 'follow-up' and extract(minute from (p_starts AT TIME ZONE 'Asia/Damascus'))::int = 50);

  if v_standby then
    v_hour_start := p_starts - interval '50 minutes';
    perform set_config('app.reserve_cap', '1', true);
    if not private.standby_followup_available(v_hour_start) then
      perform set_config('app.reserve_cap', '', true);
      raise exception 'taken';
    end if;
    perform set_config('app.reserve_cap', '', true);
    select id into v_sp from public.staff where active and is_consultant order by created_at limit 1;
    if v_sp is null then raise exception 'taken'; end if;
    chosen_start := p_starts;
    nt := 'موعد انتظار (على الدور)' || coalesce(' — ' || nt, '');
  else
    perform set_config('app.reserve_cap', '1', true);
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
    perform set_config('app.reserve_cap', '', true);
    if not coalesce(r.ok, false) then raise exception 'taken'; end if;
    v_sp := case when svc.is_consultation then r.sp end;
  end if;

  v_visit_day := (chosen_start AT TIME ZONE 'Asia/Damascus')::date;
  if not svc.is_consultation
     and v_today between date '2026-12-06' and date '2026-12-15'
     and v_visit_day between date '2026-12-08' and date '2026-12-15' then
    v_price := round(v_price * 0.8)::int;
  end if;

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

  if v_standby then
    perform set_config('app.vip_override', '1', true);
  end if;
  insert into public.appointments (patient_id, service_key, specialist_id, room_id, starts_at, minutes, status, price, source, note, level_id, is_waitlist_slot)
  values (pid, svc.key, v_sp, svc.room_id, chosen_start, v_min, 'confirmed', v_price, 'public', nt, lvl.id, v_standby)
  returning * into rec;
  if v_standby then
    perform set_config('app.vip_override', '', true);
  end if;

  perform private.pub_booking_sms(rec.id);

  select name into sp_name from public.staff where id = rec.specialist_id;
  return jsonb_build_object(
    'starts_at', rec.starts_at, 'minutes', rec.minutes, 'service', svc.name, 'specialist', sp_name, 'phone', ph,
    'level', lvl.name, 'price', rec.price, 'consult', svc.is_consultation, 'status', rec.status, 'standby', v_standby
  );
end $function$;

-- Also update public_book_vip to accept the 5th :50 standby slot for 'follow-up'
create or replace function public.public_book_vip(
  p_service text,
  p_starts timestamp with time zone,
  p_specialist uuid,
  p_name text,
  p_phone text,
  p_note text DEFAULT NULL::text,
  p_level uuid DEFAULT NULL::uuid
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
  v_standby boolean := false;
  v_hour_start timestamptz;
  v_sp uuid;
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
  v_price := (ceil(v_base * private.vip_factor() / 5.0) * 5)::int;

  if p_starts is null or p_starts <= now() then raise exception 'past'; end if;
  if p_starts > now() + interval '95 days' then raise exception 'too_far'; end if;
  if not private.pub_in_hours(p_starts, v_min) then raise exception 'closed'; end if;

  perform pg_advisory_xact_lock(hashtext('book-appointments'));
  perform set_config('app.reserve_cap', '', true);

  v_standby := (svc.key = 'follow-up' and extract(minute from (p_starts AT TIME ZONE 'Asia/Damascus'))::int = 50);

  if v_standby then
    v_hour_start := p_starts - interval '50 minutes';
    if not private.standby_followup_available(v_hour_start) then
      raise exception 'taken';
    end if;
    select id into v_sp from public.staff where active and is_consultant order by created_at limit 1;
    if v_sp is null then raise exception 'taken'; end if;
    chosen_start := p_starts;
    nt := 'موعد انتظار (على الدور)' || coalesce(' — ' || nt, '');
  else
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
    v_sp := case when svc.is_consultation then r.sp end;
  end if;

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

  if v_standby then
    perform set_config('app.vip_override', '1', true);
  end if;
  insert into public.appointments (
    patient_id, service_key, specialist_id, room_id, starts_at, minutes, status, price, source, note, level_id, vip, is_waitlist_slot
  ) values (
    pid, svc.key, v_sp, svc.room_id, chosen_start, v_min, 'confirmed', v_price, 'public', nt, lvl.id, true, v_standby
  ) returning * into rec;
  if v_standby then
    perform set_config('app.vip_override', '', true);
  end if;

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
    'vip', true,
    'standby', v_standby
  );
end $function$;

