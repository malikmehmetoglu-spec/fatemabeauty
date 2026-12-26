-- 0220: Allow a client to book and run multiple sessions at the exact same time when they belong
-- to different service categories (services.category_id).
-- Only overlapping appointments of the SAME category (or same service) remain blocked for the same patient.
-- Also raises the public_book_level upcoming appointment limit from 2 to 6 so a client can book 3–5 sessions.

do $mig$
declare
  d text;
  n text;
begin
  -- 1) public.book_appointment_v2: only block same-patient overlap when same service or same category
  d := pg_get_functiondef('public.book_appointment_v2(text,timestamptz,uuid,uuid,uuid,text,text,text,boolean,uuid)'::regprocedure);
  n := replace(
    d,
    $a$  if pid is not null and exists (
    select 1 from public.appointments a
    where a.patient_id = pid
      and a.status in ('pending', 'confirmed', 'checked_in', 'in_session')
      and a.starts_at < ends
      and a.starts_at + make_interval(mins => a.minutes) > p_starts
  ) then
    raise exception 'already booked at this time';
  end if;$a$,
    $b$  if pid is not null and exists (
    select 1 from public.appointments a
    left join public.services s on s.key = a.service_key
    where a.patient_id = pid
      and a.status in ('pending', 'confirmed', 'checked_in', 'in_session')
      and a.starts_at < ends
      and a.starts_at + make_interval(mins => a.minutes) > p_starts
      and (
        a.service_key = svc.key
        or (svc.category_id is not null and s.category_id = svc.category_id)
      )
  ) then
    raise exception 'already booked at this time';
  end if;$b$
  );
  if n = d then
    raise exception 'patch book_appointment_v2 overlap check failed';
  end if;
  execute n;

  -- 2) public.public_book_level: allow same-time booking across different categories, and allow up to 6 upcoming bookings
  d := pg_get_functiondef('public.public_book_level(text,timestamptz,uuid,text,text,text,uuid)'::regprocedure);
  n := replace(
    d,
    $a$    if exists (select 1 from public.appointments a
               where a.patient_id = pid and a.status in ('pending', 'confirmed', 'checked_in', 'in_session')
                 and a.starts_at < ends and a.starts_at + make_interval(mins => a.minutes) > chosen_start) then
      raise exception 'overlap';
    end if;
    if (select count(*) from public.appointments a
        where a.patient_id = pid and a.status in ('pending', 'confirmed') and a.starts_at > now()) >= 2 then
      raise exception 'limit';
    end if;$a$,
    $b$    if exists (select 1 from public.appointments a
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
    end if;$b$
  );
  if n = d then
    raise exception 'patch public_book_level overlap/limit check failed';
  end if;
  execute n;
end $mig$;
