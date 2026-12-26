-- 0225: Extend center opening hours to 09:00 AM and allow all skincare & algae sessions
-- to start from 09:00 AM instead of 10:00 AM.

-- 1. Update clinic default opening time in settings ('hours') from 10:00 to 09:00
update public.settings
set value = jsonb_set(value, '{from}', '"09:00"'::jsonb, true),
    updated_at = now()
where key = 'hours';

-- 2. Extend staff_hours start time from 10:00 to 09:00 for all active skincare & algae specialists
-- (Other departments like consultations [11:00], hair [10:00], and lashes [10:00] keep their own schedules)
update public.staff_hours sh
set starts = '09:00:00'
where sh.starts = '10:00:00'
  and sh.staff_id in (
    select distinct ss.staff_id
    from public.staff_services ss
    join public.services s on s.key = ss.service_key
    where s.category_id in ('skin', 'algae')
  );
