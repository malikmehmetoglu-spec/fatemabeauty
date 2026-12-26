-- 0219: Prevent creating a walk-in ('walk_in') appointment for a client who already has
-- an active scheduled appointment on the same day (Damascus time).
-- Forces reception to locate the client's existing appointment and complete its arrival/payment flow.

create or replace function private.block_walk_in_if_booked_today()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_day date;
  v_phone text;
  v_existing record;
begin
  if new.source is distinct from 'walk_in' or new.status in ('cancelled', 'no_show') then
    return new;
  end if;

  v_day := (new.starts_at AT TIME ZONE 'Asia/Damascus')::date;
  v_phone := private.norm_phone_sy(new.walk_in_phone);
  if v_phone is null and new.patient_id is not null then
    select private.norm_phone_sy(phone) into v_phone from public.patients where id = new.patient_id;
  end if;

  select a.id, a.starts_at
    into v_existing
    from public.appointments a
    left join public.patients p on p.id = a.patient_id
   where (a.starts_at AT TIME ZONE 'Asia/Damascus')::date = v_day
     and a.status not in ('cancelled', 'no_show')
     and a.source <> 'walk_in'
     and (
       (new.patient_id is not null and a.patient_id = new.patient_id)
       or (v_phone is not null and (
            private.norm_phone_sy(a.walk_in_phone) = v_phone
            or private.norm_phone_sy(p.phone) = v_phone
          ))
     )
   order by a.starts_at
   limit 1;

  if v_existing.id is not null then
    raise exception 'لهذه العميلة موعد محجوز بالفعل اليوم (الساعة %) — لا يمكن تسجيل حضور مباشر. ابحثي عن موعدها في جدول اليوم وأتمّي إجراءاته.',
      to_char(v_existing.starts_at AT TIME ZONE 'Asia/Damascus', 'HH12:MI');
  end if;

  return new;
end $function$;

drop trigger if exists appointments_z_block_walk_in_if_booked_today on public.appointments;
create trigger appointments_z_block_walk_in_if_booked_today
  before insert on public.appointments
  for each row execute function private.block_walk_in_if_booked_today();
