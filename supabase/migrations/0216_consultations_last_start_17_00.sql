-- 0216: Exclude consultations from the 20:00 extension and restore their latest start time to 17:00 (5:00 PM).
UPDATE public.services
SET last_start = '17:00'
WHERE is_consultation = true;
