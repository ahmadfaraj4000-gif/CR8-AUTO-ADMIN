-- Run after couponBatches.sql in an isolated test database.
\set ON_ERROR_STOP on
create table if not exists public.invoices(id uuid primary key,revision uuid,document jsonb);
\ir ../migrations/document-coupons.sql
\ir ../migrations/website-coupons.sql
begin;
do $$
declare lead uuid; doc uuid:=gen_random_uuid(); rev uuid:=gen_random_uuid(); request uuid:=gen_random_uuid();
 c public.coupons; reused public.coupons; b public.bookings;
begin
  insert into website_coupons(code,discount_type,discount,valid_through,max_uses) values('SHOP25','percent',25,current_date+1,2);
  assert not exists(select from live_website_offers());
  update website_coupons set published=true;
  assert exists(select from live_website_offers());
  insert into bookings(email,coupon_code) values('a@example.com','shop25') returning * into b;
  assert b.coupon_amount=25 and b.coupon_type='percent';
  insert into bookings(email,coupon_code) values('b@example.com','SHOP25');
  assert not exists(select from live_website_offers());
  begin
    insert into bookings(email,coupon_code) values('c@example.com','SHOP25');
    raise exception 'Beyond cap' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='CR8_INVALID_COUPON'; end;
  insert into estimate_leads(email) values('document@example.org') returning id into lead;
  assert not exists(select from coupons where estimate_id=lead);
  insert into invoices(id,revision,document) values(doc,rev,jsonb_build_object('invoice',jsonb_build_object('customerEmail','Document@example.org','estimateLeadId',lead)));
  begin
    perform public.document_coupon(doc,rev,request,'percent',15);
    raise exception 'Missing date accepted' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='Choose today or a future date'; end;
  c:=public.document_coupon(doc,rev,request,'percent',15,null,current_date+37);
  assert c.email_lead_id=lead and c.discount=15 and c.email_document_id=doc;
  assert c.expires_at=((current_date+38)::timestamp at time zone 'America/New_York');
  reused:=public.document_coupon(doc,rev,request,'percent',15,null,current_date+37);
  assert c.code=reused.code;
  reused:=public.document_coupon(doc,rev,gen_random_uuid(),'percent',15,c.code);
  assert c.expires_at=reused.expires_at;
  insert into bookings(email,coupon_code) values(c.email,c.code) returning * into b;
  assert b.coupon_estimate_id=lead and b.coupon_amount=15;
  begin
    perform public.document_coupon(doc,rev,gen_random_uuid(),'percent',15,c.code);
    raise exception 'Redeemed code accepted' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='Coupon unavailable or changed'; end;
  c:=public.save_coupon('dollar',25,current_date+2,'different@example.org');
  begin
    perform public.document_coupon(doc,rev,gen_random_uuid(),'dollar',25,c.code);
    raise exception 'Wrong recipient accepted' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='Coupon unavailable or changed'; end;
end $$;
rollback;
