\set ON_ERROR_STOP on
begin;
do $$
begin
  insert into website_coupons(code,discount_type,discount,valid_through,max_uses,published) values('SITE25','percent',25,current_date+3,5,true);
  assert exists(select from live_website_offers() where code='SITE25');
  assert not exists(select from website_popup('booking'));
  update website_coupons set placement='home' where code='SITE25';
  assert exists(select from website_popup('home') where code='SITE25');
  assert not exists(select from live_website_offers() where code='SITE25');
  assert not exists(select from website_popup('booking'));
  update website_coupons set placement='booking' where code='SITE25';
  assert exists(select from website_popup('booking') where code='SITE25');
  assert not exists(select from website_popup('home'));
  update website_coupons set placement='both' where code='SITE25';
  assert exists(select from website_popup('home') where code='SITE25');
  assert exists(select from website_popup('booking') where code='SITE25');
  update website_coupons set placement='hidden' where code='SITE25';
  assert not exists(select from website_popup('home'));
  assert not exists(select from website_popup('booking'));
  assert not exists(select from live_website_offers() where code='SITE25');
  update website_coupons set placement='both',published=false where code='SITE25';
  assert not exists(select from website_popup('home'));
  update website_coupons set published=true,uses=max_uses where code='SITE25';
  assert not exists(select from website_popup('booking'));
end $$;
rollback;
