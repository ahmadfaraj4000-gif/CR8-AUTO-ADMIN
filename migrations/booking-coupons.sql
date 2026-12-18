begin;
alter table public.bookings add column if not exists coupon_code text,
  add column if not exists coupon_estimate_id uuid references public.estimate_leads(id) on delete set null;

-- The date is inclusive in the shop's time zone, including daylight-saving changes.
create or replace function public.date_coupon(valid_through date, recipient text default null, existing_code text default null)
returns public.coupons language plpgsql security definer set search_path='' as $$
declare result public.coupons;
begin
  if not exists (select 1 from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner')) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  if valid_through is null or not isfinite(valid_through) or valid_through < (clock_timestamp() at time zone 'America/New_York')::date then
    raise exception 'Choose today or a future date';
  end if;
  if existing_code is null then
    result := public.manage_coupon(recipient,null);
    existing_code := result.code;
  end if;
  update public.coupons set expires_at=((valid_through+1)::timestamp at time zone 'America/New_York')
    where code=existing_code and redeemed_at is null returning * into result;
  if not found then raise exception 'Code is missing or already redeemed'; end if;
  return result;
end $$;
revoke all on function public.date_coupon(date,text,text) from public,anon;
grant execute on function public.date_coupon(date,text,text) to authenticated;

create or replace function cr8_internal.booking_coupon() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if new.coupon_code is distinct from old.coupon_code or
      (new.coupon_estimate_id is distinct from old.coupon_estimate_id and new.coupon_estimate_id is not null) then
      raise exception 'Cannot change a booking coupon';
    end if;
    return new;
  end if;
  if tg_when='BEFORE' then
    new.coupon_estimate_id := null;
    new.coupon_code := nullif(trim(new.coupon_code),'');
    if new.coupon_code is null then return new; end if;
    select estimate_id into new.coupon_estimate_id from public.coupons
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
create trigger check_booking_coupon before insert or update of coupon_code,coupon_estimate_id on public.bookings
for each row execute function cr8_internal.booking_coupon();
create trigger apply_booking_coupon after insert on public.bookings
for each row execute function cr8_internal.booking_coupon();
notify pgrst,'reload schema';
commit;
