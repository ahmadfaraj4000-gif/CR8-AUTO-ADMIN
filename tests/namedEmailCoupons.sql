-- In a disposable database after documentCoupons.sql
\set ON_ERROR_STOP on
\ir ../migrations/named-email-coupons.sql
begin;
do $$
declare batch uuid:=gen_random_uuid(); c public.coupons; d uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); b public.bookings;
begin
  assert not has_function_privilege('anon','public.generate_email_coupons(uuid,text,integer,text,numeric,date)','execute');
  perform public.generate_email_coupons(batch,'Winter',500,'percent',17,current_date+5);
  perform public.generate_email_coupons(batch,'Winter',500,'percent',17,current_date+5);
  assert (select count(distinct code) from coupons where batch_id=batch and email is null and coupon_name='Winter')=500;
  select * into strict c from public.generate_email_coupons(gen_random_uuid(),'Repair',1,'dollar',80,current_date+10);
  begin
    insert into bookings(email,coupon_code) values('a@example.org',c.code);
    raise exception 'Unassigned code accepted' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='CR8_INVALID_COUPON'; end;
  insert into invoices(id,revision,document) values(d,r,'{"invoice":{"customerEmail":"a@example.org"}}');
  begin
    perform document_coupon(d,r,gen_random_uuid(),'percent',80,c.code,current_date+10);
    raise exception 'Stale promotion accepted' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='Coupon unavailable or changed'; end;
  assert (select email is null from coupons where code=c.code);
  c:=document_coupon(d,r,gen_random_uuid(),'dollar',80,c.code,current_date+10);
  assert c.email='a@example.org' and c.email_document_id=d;
  update invoices set document='{"invoice":{"customerEmail":"b@example.org"}}' where id=d;
  begin
    perform document_coupon(d,r,gen_random_uuid(),'dollar',80,c.code,current_date+10);
    raise exception 'Reassigned code' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='Coupon unavailable or changed'; end;
  insert into bookings(email,coupon_code) values('a@example.org',c.code) returning * into b;
  assert b.coupon_amount=80;
end $$;
rollback;
