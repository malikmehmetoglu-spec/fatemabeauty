-- 0215: Update global booking_rules.last_start from 17:00 to 20:00 (8:00 PM)
-- while keeping per-service exceptions (glow = 16:30, lash-lift = 15:00) intact.

UPDATE public.settings
SET value = jsonb_set(value, '{last_start}', '"20:00"'::jsonb, true)
WHERE key = 'booking_rules';

CREATE OR REPLACE FUNCTION private.appointments_booking_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare b text; ls time; m int;
begin
  if new.status in ('cancelled', 'no_show') then return new; end if;
  if tg_op = 'UPDATE' and new.starts_at = old.starts_at and new.specialist_id is not distinct from old.specialist_id
     and new.service_key is not distinct from old.service_key then return new; end if;
  b := private.booking_rule_block(new.starts_at, new.specialist_id);
  if b = 'closed_day' then raise exception 'المركز مغلق يوم الجمعة — لا يمكن حجز موعد.'; end if;
  if b = 'after_last' then raise exception 'آخر موعد يمكن حجزه الساعة 8:00 مساءً.'; end if;
  if b = 'consultant_off' then raise exception 'يوم الثلاثاء عطلة الاستشارية — اختاري يوماً آخر.'; end if;
  select s.last_start into ls from public.services s where s.key = new.service_key;
  if ls is not null and (new.starts_at at time zone 'Asia/Damascus')::time > ls then
    m := extract(hour from ls)::int;
    raise exception 'آخر موعد لهذه الجلسة الساعة %:% مساءً.', case when m > 12 then m - 12 else m end, to_char(ls, 'MI');
  end if;
  return new;
end $function$;
