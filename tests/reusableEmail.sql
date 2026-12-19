-- Run after reusable-email.sql in the isolated booking test database.
\set ON_ERROR_STOP on
begin;
do $$
declare c public.coupons; a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); rev uuid:=gen_random_uuid();
  lead uuid; booked public.bookings; batch uuid:=gen_random_uuid();
begin
  insert into estimate_leads(email) values('a@example.org') returning id into lead;
  insert into invoices(id,revision,document) values
    (a,rev,jsonb_build_object('invoice',jsonb_build_object('customerEmail','A@example.org','estimateLeadId',lead))),
    (b,rev,'{"invoice":{"customerEmail":"b@example.org"}}');
  select * into strict c from configure_email_coupon(3,2,'percent',15,current_date+9,null,batch,'Spring',1);
  assert c.shared and c.uses=0;
  perform document_coupon(a,rev,gen_random_uuid(),'percent',15,c.code,current_date+9);
  perform document_coupon(a,rev,gen_random_uuid(),'percent',15,c.code,current_date+9);
  perform document_coupon(b,rev,gen_random_uuid(),'percent',15,c.code,current_date+9);
  assert (select uses from coupons where code=c.code)=0;
  begin
    insert into bookings(email,coupon_code) values('other@example.org',c.code);
    raise exception 'Unsent recipient accepted' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='CR8_INVALID_COUPON'; end;
  insert into bookings(email,coupon_code,slot) values('A@EXAMPLE.ORG',c.code,98521) returning * into booked;
  assert booked.coupon_estimate_id=lead and booked.coupon_amount=15;
  insert into bookings(email,coupon_code,slot) values('a@example.org',c.code,98521) on conflict do nothing;
  assert (select uses from coupons where code=c.code)=1;
  perform pause_email_coupon(c.code,true);
  assert not exists(select from available_email_coupons('a@example.org') where code=c.code);
  begin
    insert into bookings(email,coupon_code) values('a@example.org',c.code);
    raise exception 'Paused' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='CR8_INVALID_COUPON'; end;
  perform pause_email_coupon(c.code,false);
  insert into bookings(email,coupon_code) values('a@example.org',c.code);
  assert not exists(select from available_email_coupons('a@example.org') where code=c.code);
  begin
    insert into bookings(email,coupon_code) values('a@example.org',c.code);
    raise exception 'Customer limit' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='CR8_INVALID_COUPON'; end;
  insert into bookings(email,coupon_code) values('b@example.org',c.code) returning * into booked;
  assert booked.coupon_estimate_id is null;
  assert not exists(select from available_email_coupons('b@example.org') where code=c.code);
  begin
    insert into bookings(email,coupon_code) values('b@example.org',c.code);
    raise exception 'Total limit' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='CR8_INVALID_COUPON'; end;
  perform configure_email_coupon(null,2,'percent',15,current_date+9,c.code);
  insert into bookings(email,coupon_code) values('b@example.org',c.code);
  assert (select uses from coupons where code=c.code)=4;
  select * into strict c from configure_email_coupon(1,1,'dollar',50,current_date+7,null,gen_random_uuid(),'Private',1);
  perform document_coupon(a,rev,gen_random_uuid(),'dollar',50,c.code);
  assert not exists(select from available_email_coupons('b@example.org') where code=c.code);
  perform configure_email_coupon(10,1,'dollar',50,current_date+7,c.code);
  perform document_coupon(b,rev,gen_random_uuid(),'dollar',50,c.code);
  insert into bookings(email,coupon_code) values('a@example.org',c.code),('b@example.org',c.code);
  assert (select uses from coupons where code=c.code)=2;
end $$;
rollback;
