-- Run only in an empty disposable PostgreSQL database.
\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create table public.profiles (id uuid, active boolean, role text);
create table public.estimate_leads(id uuid primary key default gen_random_uuid(),email text);
create table public.bookings(id uuid primary key default gen_random_uuid(), email text, slot int unique);
\ir ../migrations/coupons.sql
\ir ../migrations/booking-coupons.sql
insert into profiles values(auth.uid(),false,'admin');
do $$
declare c public.coupons; lead uuid;
begin
  begin
    perform public.date_coupon(current_date,'test@example.org');
    raise exception 'inactive admin accepted';
  exception when insufficient_privilege then null; end;
  update profiles set active=true;
  c := public.date_coupon('2032-03-14','test@example.org');
  assert c.expires_at='2032-03-15 04:00Z'::timestamptz;
  c := public.date_coupon('2032-12-31',null,c.code);
  assert c.expires_at='2033-01-01 05:00Z'::timestamptz;
  insert into bookings(slot) values(1);
  insert into bookings(slot,email,coupon_code) values(1,c.email,c.code) on conflict do nothing;
  assert (select redeemed_at is null from coupons where code=c.code);
  update coupons set expires_at=now()-interval '1 day' where code=c.code;
  begin
    insert into bookings(email,coupon_code) values(c.email,c.code);
    raise exception 'expired code accepted' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='CR8_INVALID_COUPON'; end;
  insert into estimate_leads(email) values('Test@Example.org') returning id into lead;
  select * into c from coupons where estimate_id=lead;
  begin
    insert into bookings(email,coupon_code) values('other@example.org',c.code);
    raise exception 'wrong email accepted' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='CR8_INVALID_COUPON'; end;
  insert into bookings(slot,email,coupon_code) values(2,' Test@Example.org ',c.code);
  assert (select coupon_estimate_id=lead from bookings where slot=2);
  assert (select redeemed_at is not null from coupons where code=c.code);
  begin
    insert into bookings(email,coupon_code) values(c.email,c.code);
    raise exception 'duplicate accepted' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='CR8_INVALID_COUPON'; end;
  assert (select count(*)=2 from bookings);
end $$;
