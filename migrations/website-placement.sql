begin;
alter table public.website_coupons add column placement text not null default 'listing'
  check(placement in ('listing','home','booking','both','hidden')),
  add column featured_at timestamptz not null default now();
update public.website_coupons set placement='both' where homepage;
grant insert(placement),update(placement) on public.website_coupons to authenticated;
create function cr8_internal.website_priority() returns trigger language plpgsql set search_path='' as $$
begin
  if new.placement is distinct from old.placement or (new.published and not old.published) then
    new.featured_at=clock_timestamp();
  end if;
  return new;
end $$;
create trigger website_priority before update of placement,published on public.website_coupons
  for each row execute function cr8_internal.website_priority();

create or replace function public.live_website_offers() returns table(code text,discount_type text,discount numeric,valid_through date)
language sql stable security definer set search_path='' as $$
  select code,discount_type,discount,valid_through from public.website_coupons
  where published and uses<max_uses and placement in ('listing','both','booking')
    and valid_through>=(now() at time zone 'America/New_York')::date order by valid_through,code
$$;
create function public.website_popup(screen text) returns table(code text,discount_type text,discount numeric)
language sql stable security definer set search_path='' as $$
  select code,discount_type,discount from public.website_coupons
  where screen in ('home','booking') and placement in ('both',screen)
    and published and uses<max_uses and valid_through>=(now() at time zone 'America/New_York')::date
  order by featured_at desc,code limit 1
$$;
revoke all on function public.website_popup(text) from public;
grant execute on function public.website_popup(text) to anon,authenticated;
revoke execute on function public.feature_website_coupon(text,boolean) from authenticated;
create or replace function public.homepage_coupon() returns table(code text,discount_type text,discount numeric)
language sql stable security definer set search_path='' as $$
  select * from public.website_popup('home')
$$;
notify pgrst,'reload schema';
commit;
