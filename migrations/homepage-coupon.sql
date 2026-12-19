begin;
alter table public.website_coupons add column coupon_name text check(length(coupon_name)<=60),
  add column homepage boolean not null default false;
grant insert(coupon_name),update(coupon_name) on public.website_coupons to authenticated;
create unique index one_homepage_offer on public.website_coupons(homepage) where homepage;

create function public.feature_website_coupon(target text,show_offer boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner')) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cr8-homepage-coupon',0));
  if show_offer then
    update public.website_coupons set homepage=false where homepage;
    update public.website_coupons set homepage=true where code=target and published and uses<max_uses
      and valid_through>=(clock_timestamp() at time zone 'America/New_York')::date;
    if not found then raise exception 'Publish an active code before showing it on the homepage'; end if;
  else
    update public.website_coupons set homepage=false where code=target;
  end if;
end $$;
revoke all on function public.feature_website_coupon(text,boolean) from public,anon;
grant execute on function public.feature_website_coupon(text,boolean) to authenticated;

create function public.homepage_coupon() returns table(code text,discount_type text,discount numeric)
language sql stable security definer set search_path='' as $$
  select code,discount_type,discount from public.website_coupons where homepage and published
    and uses<max_uses and valid_through>=(now() at time zone 'America/New_York')::date
$$;
revoke all on function public.homepage_coupon() from public;
grant execute on function public.homepage_coupon() to anon,authenticated;
notify pgrst,'reload schema';
commit;
