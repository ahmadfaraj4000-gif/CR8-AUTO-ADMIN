begin;
create schema if not exists cr8_internal;
revoke all on schema cr8_internal from public, anon, authenticated;

create table if not exists public.coupons (
  code text primary key check (code ~ '^[1-9][0-9]{5}$'),
  estimate_id uuid unique references public.estimate_leads(id) on delete set null,
  email text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '336 hours',
  redeemed_at timestamptz,
  discount integer not null default 250 check (discount = 250)
);
alter table public.coupons enable row level security;
revoke all on public.coupons from public, anon, authenticated;
grant select on public.coupons to authenticated;
drop policy if exists coupon_staff on public.coupons;
create policy coupon_staff on public.coupons for select to authenticated using (
  exists (select from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner'))
);

create or replace function cr8_internal.issue_coupon(recipient text, lead_id uuid)
returns public.coupons language plpgsql set search_path='' as $$
declare result public.coupons;
begin
  for attempt in 1..32 loop
    insert into public.coupons(code,email,estimate_id)
    values ((100000 + (('x'||left(replace(gen_random_uuid()::text,'-',''),8))::bit(32)::bigint % 900000))::text,
            lower(trim(recipient)),lead_id)
    on conflict do nothing returning * into result;
    if found then return result; end if;
    if lead_id is not null then
      select * into result from public.coupons where estimate_id=lead_id;
      if found then return result; end if;
    end if;
  end loop;
  raise exception 'No coupon code available';
end $$;

create or replace function public.manage_coupon(recipient text default null, redeem_code text default null)
returns public.coupons language plpgsql security definer set search_path='' as $$
declare result public.coupons;
begin
  if not exists (select from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner')) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  if redeem_code is not null then
    update public.coupons set redeemed_at=clock_timestamp()
    where code=redeem_code and redeemed_at is null and expires_at>clock_timestamp()
    returning * into result;
    if not found then raise exception 'Coupon is expired, invalid or already used'; end if;
    return result;
  end if;
  if coalesce(trim(recipient),'') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Enter a valid email address';
  end if;
  return cr8_internal.issue_coupon(recipient,null);
end $$;
revoke all on function public.manage_coupon(text,text) from public, anon;
grant execute on function public.manage_coupon(text,text) to authenticated;

-- PostgreSQL runs AFTER INSERT triggers alphabetically, before notify_cr8_new_estimate_lead.
create or replace function cr8_internal.estimate_coupon() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if nullif(trim(new.email),'') is not null then
    perform cr8_internal.issue_coupon(new.email,new.id);
  end if;
  return new;
end $$;
drop trigger if exists create_estimate_coupon on public.estimate_leads;
create trigger create_estimate_coupon after insert on public.estimate_leads
for each row execute function cr8_internal.estimate_coupon();
commit;
