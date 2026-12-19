begin;
-- Keep the shop alert and the customer acknowledgment. Stop issuing codes on receipt.
alter table public.estimate_leads disable trigger create_estimate_coupon;
alter table public.coupons disable trigger apply_estimate_offer;
alter table public.coupons add column email_document_id uuid references public.invoices(id) on delete set null,
  add column email_lead_id uuid references public.estimate_leads(id) on delete set null,
  add column issuance_id uuid unique;

create function public.document_coupon(doc_id uuid, doc_revision uuid, issuance uuid,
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
    if lead is not null and coalesce(result.estimate_id,result.email_lead_id,lead)<>lead then
      raise exception 'Coupon belongs to another estimate';
    end if;
  end if;
  if result.email<>address or result.redeemed_at is not null or result.expires_at<=clock_timestamp()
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
