-- Run after couponValues.sql in an isolated test database.
\set ON_ERROR_STOP on
\ir ../migrations/coupon-batches.sql
begin;
do $$
declare batch uuid:=gen_random_uuid(); emails text[]:=array['a@example.org','A@example.org','b@example.org']; count_before integer;
begin
  assert not has_function_privilege('anon','public.issue_coupon_batch(uuid,text[],integer,text,numeric,date)','execute');
  update profiles set active=false;
  begin
    perform public.issue_coupon_batch(batch,emails,3,'percent',12.5,current_date+7);
    raise exception 'Inactive admin accepted';
  exception when insufficient_privilege then null; end;
  update profiles set active=true;
  perform public.issue_coupon_batch(batch,emails,3,'percent',12.5,current_date+7);
  perform public.issue_coupon_batch(batch,emails,3,'percent',12.5,current_date+7);
  assert (select count(distinct code)=6 and count(distinct email)=2 and bool_and(discount=12.5 and discount_type='percent') from coupons where batch_id=batch);
  select count(*) into count_before from coupons;
  begin
    perform public.issue_coupon_batch(gen_random_uuid(),array['a@example.org','z-bad'],2,'dollar',25,current_date+7);
    raise exception 'Invalid batch accepted' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='Check the recipient email addresses'; end;
  assert (select count(*)=count_before from coupons);
  assert (select count(*)=500 from public.issue_coupon_batch(gen_random_uuid(),array['example@example.org'],500,'dollar',25,current_date+7));
  begin
    perform public.issue_coupon_batch(gen_random_uuid(),emails,251,'percent',5,current_date+7);
    raise exception 'Oversized batch accepted' using errcode='XX000';
  exception when raise_exception then assert sqlerrm='Maximum 500 codes per batch'; end;
end $$;
rollback;
