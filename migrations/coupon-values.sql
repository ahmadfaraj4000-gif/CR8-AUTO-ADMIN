begin;
alter table public.coupons drop constraint coupons_discount_check,
  alter column discount type numeric using discount::numeric,
  add column discount_type text not null default 'dollar';
alter table public.coupons add constraint coupon_value_valid check (
  discount_type in ('dollar','percent') and discount>0 and discount=round(discount,2)
  and discount<=case when discount_type='percent' then 100 else 99999999.99 end
);

create table cr8_internal.estimate_offer (
  singleton boolean primary key default true check(singleton),
  discount_type text not null check(discount_type in ('dollar','percent')),
  discount numeric not null check(discount>0 and discount=round(discount,2)
    and discount<=case when discount_type='percent' then 100 else 99999999.99 end)
);
alter table cr8_internal.estimate_offer enable row level security;
revoke all on cr8_internal.estimate_offer from public,anon,authenticated;
insert into cr8_internal.estimate_offer(discount_type,discount) values('dollar',250);

create function public.estimate_offer(kind text default null, amount numeric default null)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not exists (select 1 from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner')) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  if kind is not null or amount is not null then
    update cr8_internal.estimate_offer set discount_type=kind,discount=amount where singleton;
  end if;
  return (select to_jsonb(o) from cr8_internal.estimate_offer o where singleton);
end $$;
revoke all on function public.estimate_offer(text,numeric) from public,anon;
grant execute on function public.estimate_offer(text,numeric) to authenticated;

create function cr8_internal.apply_estimate_offer() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  select discount_type,discount into new.discount_type,new.discount from cr8_internal.estimate_offer where singleton;
  return new;
end $$;
revoke all on function cr8_internal.apply_estimate_offer() from public,anon,authenticated;
create trigger apply_estimate_offer before insert on public.coupons
for each row when (new.estimate_id is not null) execute function cr8_internal.apply_estimate_offer();

create function public.save_coupon(kind text,amount numeric,valid_through date,recipient text default null,existing_code text default null)
returns public.coupons language plpgsql security definer set search_path='' as $$
declare result public.coupons; previous_end timestamptz;
begin
  if not exists (select 1 from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner')) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  select expires_at into previous_end from public.coupons where code=existing_code for update;
  result := public.date_coupon(valid_through,recipient,existing_code);
  update public.coupons set discount_type=kind,discount=amount,
    expires_at=case when previous_end>clock_timestamp() and
      ((previous_end-interval '1 microsecond') at time zone 'America/New_York')::date=valid_through
      then previous_end else expires_at end
    where code=result.code and redeemed_at is null returning * into strict result;
  return result;
end $$;
revoke all on function public.save_coupon(text,numeric,date,text,text) from public,anon;
grant execute on function public.save_coupon(text,numeric,date,text,text) to authenticated;

-- Bind the redeemed value to the booking. Never trust a discount supplied by the browser.
alter table public.bookings add column coupon_type text, add column coupon_amount numeric;
create or replace function cr8_internal.booking_coupon() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if new.coupon_type is distinct from old.coupon_type or new.coupon_amount is distinct from old.coupon_amount or
      new.coupon_code is distinct from old.coupon_code or
      (new.coupon_estimate_id is distinct from old.coupon_estimate_id and new.coupon_estimate_id is not null) then
      raise exception 'Cannot change a booking coupon';
    end if;
    return new;
  end if;
  if tg_when='BEFORE' then
    new.coupon_type := null;
    new.coupon_amount := null;
    new.coupon_estimate_id := null;
    new.coupon_code := nullif(trim(new.coupon_code),'');
    if new.coupon_code is null then return new; end if;
    select estimate_id,discount_type,discount into new.coupon_estimate_id,new.coupon_type,new.coupon_amount from public.coupons
      where code=new.coupon_code and email=lower(trim(new.email))
        and expires_at>clock_timestamp() and redeemed_at is null for update;
    if not found then raise exception 'CR8_INVALID_COUPON'; end if;
  elsif new.coupon_code is not null then
    -- An ignored insert (duplicate time slot) must never consume the code.
    update public.coupons set redeemed_at=clock_timestamp()
      where code=new.coupon_code and redeemed_at is null and expires_at>clock_timestamp();
    if not found then raise exception 'CR8_INVALID_COUPON'; end if;
  end if;
  return new;
end $$;
revoke all on function cr8_internal.booking_coupon() from public,anon,authenticated;
create trigger lock_booking_discount before update of coupon_type,coupon_amount on public.bookings
for each row execute function cr8_internal.booking_coupon();

create or replace function public.notify_cr8_new_record()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  function_url text := 'https://llrjzyhdphitrjzbstoq.supabase.co/functions/v1/send-cr8-notifications';
  webhook_secret text;
  coupon jsonb;
begin
  select decrypted_secret into webhook_secret from vault.decrypted_secrets
    where name='CR8_NOTIFY_WEBHOOK_SECRET';
  if webhook_secret is null then
    raise warning 'Missing CR8 notification secret';
    return new;
  end if;
  if TG_TABLE_NAME='estimate_leads' then
    select jsonb_build_object('code',code,'expires_at',expires_at,'discount',discount,'discount_type',discount_type)
      into coupon from public.coupons where estimate_id=new.id;
  end if;
  perform net.http_post(
    url := function_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cr8-webhook-secret', webhook_secret
    ),
    body := jsonb_build_object(
      'type', TG_OP,
      'table', TG_TABLE_NAME,
      'record', to_jsonb(NEW),
      'coupon', coupon
    ),
    timeout_milliseconds := 10000
  );

  return NEW;
exception when others then
  raise warning 'Could not enqueue CR8 notification (%)', sqlstate;
  return new;
end;
$$;
notify pgrst,'reload schema';
commit;
