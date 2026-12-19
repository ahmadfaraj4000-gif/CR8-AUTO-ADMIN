begin;
alter table public.coupons add column coupon_name text, alter column email drop not null;
alter table public.coupons add constraint named_unassigned check (
  email is not null or (nullif(trim(coupon_name),'') is not null and email_document_id is null and redeemed_at is null)
);

create function public.generate_email_coupons(request_id uuid, name text, quantity integer,
  kind text, amount numeric, valid_through date) returns setof public.coupons
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner')) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  if request_id is null or coalesce(length(trim(name)),0) not between 1 and 60
    or coalesce(quantity,0) not between 1 and 500 then raise exception 'Enter a coupon name and quantity from 1 to 500'; end if;
  if valid_through is null or not isfinite(valid_through) or valid_through<(clock_timestamp() at time zone 'America/New_York')::date then
    raise exception 'Choose today or a future date';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(request_id::text,0));
  if not exists(select from public.coupons where batch_id=request_id) then
    for i in 1..quantity loop
      for attempt in 1..32 loop
        insert into public.coupons(code,coupon_name,batch_id,discount_type,discount,expires_at)
        values((100000+(('x'||left(replace(gen_random_uuid()::text,'-',''),8))::bit(32)::bigint % 900000))::text,
          trim(name),request_id,kind,amount,(valid_through+1)::timestamp at time zone 'America/New_York')
        on conflict(code) do nothing;
        exit when found;
        if attempt=32 then raise exception 'No coupon code available'; end if;
      end loop;
    end loop;
  end if;
  return query select * from public.coupons where batch_id=request_id order by code;
end $$;
revoke all on function public.generate_email_coupons(uuid,text,integer,text,numeric,date) from public,anon;
grant execute on function public.generate_email_coupons(uuid,text,integer,text,numeric,date) to authenticated;

create or replace function public.document_coupon(doc_id uuid, doc_revision uuid, issuance uuid,
  kind text, amount numeric, existing text default null, valid_through date default null)
returns public.coupons language plpgsql security definer set search_path='' as $$
declare
  result public.coupons;
  inv jsonb;
  address text;
  lead uuid;
begin
  if not exists (select 1 from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner')) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  select document->'invoice' into strict inv from public.invoices
    where id=doc_id and revision=doc_revision for share;
  address := lower(trim(inv->>'customerEmail'));
  if coalesce(address,'')='' or issuance is null then raise exception 'Missing recipient or request'; end if;
  select id into lead from public.estimate_leads
    where id=nullif(inv->>'estimateLeadId','')::uuid and lower(trim(email))=address;
  perform pg_advisory_xact_lock(hashtextextended(issuance::text,0));
  if existing is null then
    select * into result from public.coupons where issuance_id=issuance for update;
    if not found then
      result := public.save_coupon(kind,amount,valid_through,address);
      update public.coupons set email_document_id=doc_id,
        email_lead_id=lead,issuance_id=issuance
        where code=result.code returning * into strict result;
    end if;
    if result.expires_at is distinct from ((valid_through+1)::timestamp at time zone 'America/New_York') then
      raise exception 'Expiration changed';
    end if;
    if result.email_document_id is distinct from doc_id then raise exception 'Wrong document'; end if;
  else
    select * into strict result from public.coupons where code=existing for update;
    if valid_through is not null and ((result.expires_at-interval '1 microsecond') at time zone 'America/New_York')::date<>valid_through then
      raise exception 'Expiration changed';
    end if;
    if result.email is null and result.coupon_name is not null then
      update public.coupons set email=address,email_document_id=doc_id,email_lead_id=lead,issuance_id=issuance
        where code=existing returning * into strict result;
    end if;
    if lead is not null and coalesce(result.estimate_id,result.email_lead_id,lead)<>lead then
      raise exception 'Coupon belongs to another estimate';
    end if;
  end if;
  if result.email is distinct from address or result.redeemed_at is not null or result.expires_at<=clock_timestamp()
    or result.discount_type is distinct from kind or result.discount is distinct from amount then
    raise exception 'Coupon unavailable or changed';
  end if;
  if existing is not null and lead is not null and result.estimate_id is null and result.email_lead_id is null then
    update public.coupons set email_lead_id=lead where code=existing returning * into strict result;
  end if;
  return result;
end $$;
revoke all on function public.document_coupon(uuid,uuid,uuid,text,numeric,text,date) from public,anon;
grant execute on function public.document_coupon(uuid,uuid,uuid,text,numeric,text,date) to authenticated;
notify pgrst,'reload schema';
commit;
