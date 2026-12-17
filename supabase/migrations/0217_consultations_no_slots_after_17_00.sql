-- 0217: Ensure 15-minute consultation slots do not extend past svc.last_start (17:00).
DROP FUNCTION IF EXISTS public.public_slots_level(date, text, uuid, text);

CREATE OR REPLACE FUNCTION public.public_slots_level(
  p_day date,
  p_service text,
  p_specialist uuid DEFAULT NULL::uuid,
  p_level uuid DEFAULT NULL::uuid
)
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
  if svc.is_consultation and p_day >= date '2026-12-09' and extract(dow from p_day) = 6 then
    return;
  end if;

  l := private.pub_link_level(p_service, p_level);
  perform set_config('app.reserve_cap', '1', true);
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
