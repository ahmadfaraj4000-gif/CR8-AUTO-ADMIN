begin;
create table public.website_coupons(
  code text primary key check(code ~ '^[A-Z][A-Z0-9]{2,19}$'),
  discount_type text not null check(discount_type in ('percent','dollar')),
  discount numeric not null check(discount>0 and round(discount,2)=discount and discount<=case when discount_type='percent' then 100 else 99999999.99 end),
  valid_through date not null check(isfinite(valid_through)),
  max_uses integer not null check(max_uses>0),
  uses integer not null default 0 check(uses between 0 and max_uses),
  published boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.website_coupons enable row level security;
revoke all on public.website_coupons from public,anon,authenticated;
grant select,insert(code,discount_type,discount,valid_through,max_uses),update(published,discount_type,discount,valid_through,max_uses) on public.website_coupons to authenticated;
create policy website_admin on public.website_coupons to authenticated using (
  exists(select from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner'))
);
create function public.live_website_offers() returns table(code text,discount_type text,discount numeric,valid_through date)
language sql stable security definer set search_path='' as $$
  select code,discount_type,discount,valid_through from public.website_coupons
  where published and uses<max_uses and valid_through>=(now() at time zone 'America/New_York')::date order by valid_through,code
$$;
revoke all on function public.live_website_offers() from public;
grant execute on function public.live_website_offers() to anon,authenticated;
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
    new.coupon_code := nullif(upper(trim(new.coupon_code)),'');
    if new.coupon_code is null then return new; end if;
    if new.coupon_code ~ '^[A-Z]' then
      select discount_type,discount into new.coupon_type,new.coupon_amount from public.website_coupons
        where code=new.coupon_code and published and uses<max_uses
          and valid_through>=(clock_timestamp() at time zone 'America/New_York')::date for update;
      if not found then raise exception 'CR8_INVALID_COUPON'; end if;
      return new;
    end if;
    select coalesce(estimate_id,email_lead_id),discount_type,discount into new.coupon_estimate_id,new.coupon_type,new.coupon_amount from public.coupons
      where code=new.coupon_code and email=lower(trim(new.email))
        and expires_at>clock_timestamp() and redeemed_at is null for update;
    if not found then raise exception 'CR8_INVALID_COUPON'; end if;
  elsif new.coupon_code ~ '^[A-Z]' then
    update public.website_coupons set uses=uses+1 where code=new.coupon_code and published and uses<max_uses;
    if not found then raise exception 'CR8_INVALID_COUPON'; end if;
  elsif new.coupon_code is not null then
    -- An ignored insert (duplicate time slot) must never consume the code.
    update public.coupons set redeemed_at=clock_timestamp()
      where code=new.coupon_code and redeemed_at is null and expires_at>clock_timestamp();
    if not found then raise exception 'CR8_INVALID_COUPON'; end if;
  end if;
  return new;
end $$;
notify pgrst,'reload schema';
commit;
