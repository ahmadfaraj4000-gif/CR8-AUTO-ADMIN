-- Run after bookingCoupons.sql in a disposable test database.
\set ON_ERROR_STOP on
\ir ../migrations/coupon-values.sql
do $$
declare c public.coupons; b public.bookings; lead uuid; bad numeric;
begin
  assert not exists(select from coupons where discount_type<>'dollar' or discount<>250);
  assert not has_function_privilege('anon','public.save_coupon(text,numeric,date,text,text)','execute');
  update profiles set active=false;
  begin
    perform public.estimate_offer('percent',15);
    raise exception 'Inactive profile accepted';
  exception when insufficient_privilege then null; end;
  update profiles set active=true;
  c:=public.save_coupon('dollar',50.75,current_date+5,'example@example.org');
  assert c.discount=50.75 and c.discount_type='dollar';
  foreach bad in array array[-1,0,100.01,1.005] loop
    begin
      perform public.save_coupon('percent',bad,current_date+6,null,c.code);
      raise exception 'Invalid discount accepted';
    exception when check_violation then null; end;
  end loop;
  c:=public.save_coupon('percent',12.5,current_date+10,null,c.code);
  insert into bookings(email,coupon_code,coupon_type,coupon_amount) values(c.email,c.code,'dollar',5000) returning * into b;
  assert b.coupon_amount=12.5 and b.coupon_type='percent';
  begin
    perform public.save_coupon('percent',99,current_date+6,null,c.code);
    raise exception 'Redeemed coupon changed' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='Code is missing or already redeemed'; end;
  perform public.estimate_offer('percent',20);
  insert into estimate_leads(email) values('auto@example.org') returning id into lead;
  select * into strict c from coupons where estimate_id=lead;
  assert c.discount_type='percent' and c.discount=20;
  perform public.estimate_offer('dollar',75);
  insert into bookings(email,coupon_code) values(c.email,c.code) returning * into b;
  assert b.coupon_amount=20 and b.coupon_type='percent' and b.coupon_estimate_id=lead;
  insert into bookings(coupon_type,coupon_amount) values('dollar',300) returning * into b;
  assert b.coupon_amount is null and b.coupon_type is null;
end $$;
