-- 0211: Temporary Syrian National Day campaign on book.fatema.beauty (2026-12-08 .. 2026-12-15 Damascus time):
--   1. Pause consultations on the public link for 3 days (2026-12-08 .. 2026-12-10 inclusive).
--   2. Apply 20% discount to non-consultation session bookings made during 2026-12-08 .. 2026-12-15
--      when the appointment date itself falls in 2026-12-08 .. 2026-12-15.
--   3. Preserve discounted public-link appointment prices in assign_visit when reception assigns the specialist on arrival.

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
  if svc.is_consultation and v_today between date '2026-12-08' and date '2026-12-10' then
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
     and v_today between date '2026-12-08' and date '2026-12-15'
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

CREATE OR REPLACE FUNCTION public.assign_visit(
  p_appt uuid,
  p_service text,
  p_level uuid DEFAULT NULL::uuid,
  p_specialist uuid DEFAULT NULL::uuid,
  p_force boolean DEFAULT false
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  a public.appointments; svc public.services; lvl public.service_levels; v_min int; v_price int; rm uuid; s timestamptz; e timestamptz;
begin
  if not (private.has_perm('calendar') or private.has_perm('kiosk_desk') or private.has_perm('queue')) then raise exception 'not allowed'; end if;
  select * into a from public.appointments where id = p_appt for update;
  if a.id is null then raise exception 'unknown appointment'; end if;
  if a.status not in ('pending', 'confirmed', 'checked_in') then raise exception 'لا يمكن تغيير جلسة بدأت أو انتهت'; end if;
  if exists (select 1 from public.invoices i where i.appointment_id = a.id and not i.void) then
    raise exception 'للموعد فاتورة صادرة — لا يمكن تغيير الجلسة';
  end if;
  select * into svc from public.services where key = p_service and active;
  if not found or svc.key = 'open-visit' then raise exception 'service not found'; end if;
  if p_specialist is not null and not exists (select 1 from public.staff where id = p_specialist and active) then raise exception 'specialist not found'; end if;

  lvl := private.resolve_level(svc.key, p_level, a.patient_id, true);
  v_min := coalesce(lvl.minutes, svc.minutes);
  v_price := coalesce(public.to_syp(lvl.price, lvl.price_currency), public.service_price_syp(svc.key), 0);
  if a.vip then
    v_price := round(v_price * 1.7);
  elsif a.source = 'public' and a.service_key = svc.key and a.level_id is not distinct from lvl.id and a.price > 0 and a.price < v_price then
    -- Preserve promotional price locked in when the client booked via the public link
    v_price := a.price;
  end if;
  rm := coalesce(svc.room_id, a.room_id);
  s := case when a.status = 'checked_in' then greatest(a.starts_at, now()) else a.starts_at end;
  e := s + make_interval(mins => v_min);

  perform pg_advisory_xact_lock(hashtext('book-appointments'));
  if not p_force and not private.is_staff() and (
       (p_specialist is not null and exists (
          select 1 from public.appointments x
          where x.id <> a.id and x.specialist_id = p_specialist and x.status in ('pending', 'confirmed', 'checked_in', 'in_session')
            and x.starts_at < e and x.starts_at + make_interval(mins => x.minutes + x.extension_minutes) > s))
    or (rm is not null and not private.room_has_space(rm, s, e, a.id))) then
    raise exception 'slot taken';
  end if;

  perform set_config('app.vip_override', '1', true);
  update public.appointments
     set service_key = svc.key, level_id = lvl.id, minutes = v_min, price = v_price, room_id = rm, specialist_id = p_specialist
   where id = a.id returning * into a;
  perform set_config('app.vip_override', '', true);
  insert into public.audit_log (actor, action, target, details)
  values (auth.uid(), 'appointment.assign', a.id::text, jsonb_build_object('service', svc.key, 'level', lvl.id, 'specialist', p_specialist, 'forced', p_force));
  return a;
end $function$;
