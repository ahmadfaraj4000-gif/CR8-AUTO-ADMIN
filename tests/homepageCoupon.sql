-- Disposable database only, after homepage-coupon.sql
\set ON_ERROR_STOP on
begin;
do $$
begin
  assert not has_function_privilege('anon','public.feature_website_coupon(text,boolean)','execute');
  insert into website_coupons(code,coupon_name,discount_type,discount,valid_through,max_uses)
    values('SAVE25','Winter','percent',25,current_date+5,2),('BODY50',null,'dollar',50,current_date+1,1);
  assert not exists(select from homepage_coupon());
  update website_coupons set published=true where code in ('SAVE25','BODY50');
  assert not exists(select from homepage_coupon());
  perform feature_website_coupon('SAVE25',true);
  assert (select code from homepage_coupon())='SAVE25';
  perform feature_website_coupon('BODY50',true);
  assert (select code from homepage_coupon())='BODY50';
  insert into bookings(email,coupon_code) values('test@example.org','BODY50');
  assert not exists(select from homepage_coupon());
  perform feature_website_coupon('SAVE25',true);
  update website_coupons set published=false where code='SAVE25';
  assert not exists(select from homepage_coupon());
  update website_coupons set published=true,valid_through=current_date-2 where code='SAVE25';
  assert not exists(select from homepage_coupon());
  perform feature_website_coupon('SAVE25',false);
  assert not exists(select from website_coupons where homepage);
end $$;
rollback;
