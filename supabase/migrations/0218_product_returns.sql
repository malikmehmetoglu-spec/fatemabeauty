-- 0218: Product returns / refunds for Cashier & POS (`public.return_products`).
-- Allows cashier / POS staff to return retail medicines & products to stock,
-- issuing a negative return invoice (credit note) so revenue, received totals,
-- payment-method totals, and stock are all updated atomically.

-- Allow negative refund payment rows in invoice_payments (amount < 0 for returns).
alter table public.invoice_payments drop constraint if exists invoice_payments_amount_check;

create or replace function public.return_products(
  p_items jsonb,
  p_method public.pay_method default 'cash'::public.pay_method,
  p_patient uuid default null::uuid,
  p_walk_in_name text default null::text,
  p_note text default null::text
)
 returns public.invoices
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  inv public.invoices;
  it jsonb;
  q int;
  qn numeric;
  price int;
  sub int := 0;
  p public.products;
  loc uuid;
  shift uuid := private.open_shift_id();
  v_note text;
begin
  if not (
    coalesce(private.perm_override('cashier'), private.has_role('{admin,accountant}'))
    or private.has_perm('pos')
  ) then
    raise exception 'not allowed';
  end if;

  if p_method not in ('cash', 'card') then
    raise exception 'cash or card only';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'empty invoice';
  end if;

  if p_patient is not null and not exists (select 1 from public.patients where id = p_patient) then
    raise exception 'unknown patient';
  end if;

  v_note := case
    when nullif(trim(p_note), '') is not null then 'مرتجع: ' || trim(p_note)
    else 'مرتجع أدوية / منتجات'
  end;

  insert into public.invoices (
    patient_id, appointment_id, method, paid, created_by, note, due_on, walk_in_name, shift_id
  ) values (
    p_patient, null, p_method, true, auth.uid(), v_note, null, nullif(trim(p_walk_in_name), ''),
    case when p_method = 'cash' then shift else null end
  ) returning * into inv;

  for it in select * from jsonb_array_elements(p_items) loop
    begin qn := coalesce((it->>'qty')::numeric, 1); exception when others then raise exception 'bad quantity'; end;
    if qn <= 0 or qn <> trunc(qn) or qn > 1000 then raise exception 'bad quantity'; end if;
    q := qn::int;

    select * into p from public.products where key = it->>'ref' for update;
    if p.key is null or not p.active or p.kind <> 'retail' or p.price is null then
      raise exception 'unavailable: %', coalesce(p.name, '?');
    end if;

    begin loc := nullif(it->>'location', '')::uuid; exception when others then raise exception 'unknown location'; end;
    loc := private.check_location(loc);
    price := p.price;

    -- Return items to stock (+q) at the chosen location
    insert into public.stock_movements (product_key, delta, reason, ref_id, note, created_by, location_id)
    values (p.key, q, 'return', inv.id, v_note, auth.uid(), loc);

    -- Record negative qty line on the credit-note invoice
    insert into public.invoice_items (invoice_id, label, qty, unit_price, kind, ref)
    values (inv.id, p.name || ' (مرتجع)', -q, price, 'product', p.key);

    sub := sub + q * price;
  end loop;

  insert into public.invoice_payments (invoice_id, amount, method, shift_id, created_by)
  values (inv.id, -sub, p_method, case when p_method = 'cash' then shift else null end, auth.uid());

  update public.invoices set
    subtotal = -sub,
    discount = 0,
    total = -sub,
    amount_paid = -sub,
    paid = true,
    method = p_method,
    refund_cash = case when p_method = 'cash' then sub else 0 end,
    refund_shift_id = case when p_method = 'cash' then shift else null end
  where id = inv.id returning * into inv;

  insert into public.audit_log (actor, action, target, details)
  values (auth.uid(), 'invoice.return', inv.no, jsonb_build_object('refund', sub, 'method', p_method));

  return inv;
end $function$;

grant execute on function public.return_products(jsonb, public.pay_method, uuid, text, text) to authenticated;

-- Ensure void_invoice also cleanly reverses a return invoice (negative qty items) if an admin voids one.
do $$ declare d text; old text := 'values (it.ref, it.qty, ''return'', inv.id, auth.uid())';
begin
  d := pg_get_functiondef('public.void_invoice(uuid,text)'::regprocedure);
  if position(old in d) > 0 then
    d := replace(d, old, 'values (it.ref, it.qty, case when it.qty < 0 then ''adjust'' else ''return'' end, inv.id, auth.uid())');
    execute d;
  end if;
end $$;
