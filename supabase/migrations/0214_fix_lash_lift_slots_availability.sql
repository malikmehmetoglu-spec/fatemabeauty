-- 0214: Ensure public_slots_level for 'lash-lift' checks private.pick_staff_m with app.reserve_cap = '1'
-- so slots that are full in غرفة الجلسات never appear as available in the booking UI.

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
  l public.service_levels;
  svc public.services;
begin
  if p_service = 'lash-lift' then
    if extract(dow from p_day) in (4, 5) then
      return;
    end if;
    perform set_config('app.reserve_cap', '1', true);
    return query
    select
      gs as starts_at,
      (
        (
          select count(*) < 3
          from public.appointments a
          where a.service_key = 'lash-lift'
            and a.status not in ('cancelled', 'no_show')
            and a.starts_at >= gs
            and a.starts_at < gs + interval '1 hour'
        )
        and coalesce((select ok from private.pick_staff_m('lash-lift', gs, null, true, 60)), false)
      ) as available
    from generate_series(
      (p_day::text || ' 12:00:00')::timestamp at time zone 'Asia/Damascus',
      (p_day::text || ' 15:00:00')::timestamp at time zone 'Asia/Damascus',
      interval '1 hour'
    ) as gs;
    perform set_config('app.reserve_cap', '', true);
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
    order by 1;
  else
    return query select * from private.slot_grid_m(p_day, p_service, null, true, l.minutes);
  end if;
  perform set_config('app.reserve_cap', '', true);
end $function$;
