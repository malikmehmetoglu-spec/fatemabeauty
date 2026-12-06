-- 0212: Activate Syrian National Day campaign starting today (2026-12-06 Damascus time):
--   1. Pause consultations for 3 days starting today: 2026-12-06 .. 2026-12-08 inclusive (returns 2026-12-09).
--   2. Allow clients booking from 2026-12-06 .. 2026-12-15 to receive the 20% discount
--      EXCLUSIVELY on session appointments whose visit date falls in 2026-12-08 .. 2026-12-15.

CREATE OR REPLACE FUNCTION public.public_book_level(
  p_service text,
  p_starts timestamp with time zone,
  p_specialist uuid,
  p_name text,
  p_phone text,
  p_note text DEFAULT NULL::text,
  p_level uuid DEFAULT NULL::uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare svc public.services; nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
        digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'); ph text; pid uuid; old_name text; r record;
        ends timestamptz; rec public.appointments; sp_name text; nt text := nullif(btrim(coalesce(p_note, '')), '');
        lvl public.service_levels; v_min int; v_price int;
        chosen_start timestamptz := p_starts; m_off int;
        v_today date := (now() AT TIME ZONE 'Asia/Damascus')::date;
        v_visit_day date;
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
               where a.patient_id = pid and a.status in ('pending', 'confirmed', 'checked_in', 'in_session')
                 and a.starts_at < ends and a.starts_at + make_interval(mins => a.minutes) > chosen_start) then
      raise exception 'overlap';
    end if;
    if (select count(*) from public.appointments a
        where a.patient_id = pid and a.status in ('pending', 'confirmed') and a.starts_at > now()) >= 2 then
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

  insert into public.appointments (patient_id, service_key, specialist_id, room_id, starts_at, minutes, status, price, source, note, level_id)
  values (pid, svc.key, case when svc.is_consultation then r.sp end, svc.room_id, chosen_start, v_min, 'confirmed', v_price, 'public', nt, lvl.id)
  returning * into rec;

  perform private.pub_booking_sms(rec.id);

  select name into sp_name from public.staff where id = rec.specialist_id;
  return jsonb_build_object('starts_at', rec.starts_at, 'minutes', rec.minutes, 'service', svc.name, 'specialist', sp_name, 'phone', ph,
                            'level', lvl.name, 'price', rec.price, 'consult', svc.is_consultation, 'status', rec.status);
end $function$;
