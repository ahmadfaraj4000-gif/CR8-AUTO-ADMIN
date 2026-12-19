begin;
alter table public.coupons
  add column max_uses integer default 1,
  add column per_customer integer not null default 1,
  add column uses integer not null default 0,
  add column paused boolean not null default false,
  add column shared boolean not null default false,
  add constraint coupon_limits check (per_customer>0 and uses>=0 and
    (max_uses is null or (max_uses>=per_customer and max_uses>=uses)));
update public.coupons set uses=1 where redeemed_at is not null;

-- Eligibility is private. Counters survive appointment status changes.
create table cr8_internal.email_recipients(
  code text references public.coupons(code) on delete cascade,
  address text,
  lead uuid references public.estimate_leads(id) on delete set null,
  uses integer not null default 0,
  primary key(code,address)
);
alter table cr8_internal.email_recipients enable row level security;
revoke all on cr8_internal.email_recipients from public,anon,authenticated;

create function public.configure_email_coupon(total_limit integer, customer_limit integer,
  kind text, amount numeric, valid_through date, existing_code text default null,
  request_id uuid default null, name text default null, quantity integer default 1)
returns setof public.coupons language plpgsql security definer set search_path='' as $$
declare c public.coupons;
begin
  if not exists(select from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner')) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  if coalesce(customer_limit,0)<1 or customer_limit>total_limit then
    raise exception 'Choose a positive customer limit within the total limit';
  end if;
  if existing_code is null then
    perform pg_advisory_xact_lock(hashtextextended(request_id::text,0));
    if not exists(select from public.coupons where batch_id=request_id) then
      perform public.generate_email_coupons(request_id,name,quantity,kind,amount,valid_through);
      update public.coupons set max_uses=total_limit,per_customer=customer_limit,
        shared=(total_limit is null or total_limit>1) where batch_id=request_id;
    end if;
    return query select * from public.coupons where batch_id=request_id order by code;
  else
    select * into strict c from public.coupons where code=existing_code for update;
    if total_limit<c.uses then raise exception 'Total limit cannot be less than recorded bookings'; end if;
    perform public.save_coupon(kind,amount,valid_through,null,existing_code);
    if not c.shared and (total_limit is null or total_limit>1) and c.email is not null then
      insert into cr8_internal.email_recipients(code,address,lead) values(c.code,c.email,coalesce(c.estimate_id,c.email_lead_id));
    end if;
    return query update public.coupons set max_uses=total_limit,per_customer=customer_limit,
      shared=(shared or total_limit is null or total_limit>1)
      where code=existing_code returning *;
  end if;
end $$;

create function public.pause_email_coupon(target text, pause boolean) returns public.coupons
language plpgsql security definer set search_path='' as $$
declare c public.coupons;
begin
  if not exists(select from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner')) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  update public.coupons set paused=pause where code=target and redeemed_at is null returning * into strict c;
  return c;
end $$;

create function public.available_email_coupons(recipient text, source_lead uuid default null)
returns setof public.coupons language sql stable security definer set search_path='' as $$
  select c.* from public.coupons c left join cr8_internal.email_recipients r
    on r.code=c.code and r.address=lower(trim(recipient))
  where exists(select from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner'))
    and not c.paused and c.redeemed_at is null and c.expires_at>now()
    and (c.max_uses is null or c.uses<c.max_uses) and coalesce(r.uses,0)<c.per_customer
    and (c.shared or ((c.email is null or c.email=lower(trim(recipient))) and
      (source_lead is null or coalesce(c.estimate_id,c.email_lead_id,source_lead)=source_lead)))
  order by c.coupon_name,c.code
$$;
revoke all on function public.configure_email_coupon(integer,integer,text,numeric,date,text,uuid,text,integer),
  public.pause_email_coupon(text,boolean),public.available_email_coupons(text,uuid) from public,anon;
grant execute on function public.configure_email_coupon(integer,integer,text,numeric,date,text,uuid,text,integer),
  public.pause_email_coupon(text,boolean),public.available_email_coupons(text,uuid) to authenticated;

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
    if result.paused or result.uses>=result.max_uses then raise exception 'Coupon unavailable'; end if;
    if result.shared then
      if result.redeemed_at is not null or result.expires_at<=clock_timestamp()
        or result.discount_type is distinct from kind or result.discount is distinct from amount then
        raise exception 'Coupon unavailable or changed';
      end if;
      insert into cr8_internal.email_recipients as r(code,address,lead) values(existing,address,lead)
        on conflict on constraint email_recipients_pkey do update set lead=coalesce(excluded.lead,r.lead)
        where r.uses<result.per_customer;
      if not found then raise exception 'Customer limit reached'; end if;
      return result;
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
create or replace function cr8_internal.booking_coupon() returns trigger
language plpgsql security definer set search_path='' as $$
declare c public.coupons; customer text:=lower(trim(new.email));
begin
  if tg_op='UPDATE' then
    if new.coupon_type is distinct from old.coupon_type or new.coupon_amount is distinct from old.coupon_amount or
      new.coupon_code is distinct from old.coupon_code or
      (new.coupon_estimate_id is distinct from old.coupon_estimate_id and new.coupon_estimate_id is not null) then
      raise exception 'Cannot change a booking coupon';
    end if;
    return new;
  end if;
  if tg_when='BEFORE' then
    new.coupon_type := null;
    new.coupon_amount := null;
    new.coupon_estimate_id := null;
    new.coupon_code := nullif(upper(trim(new.coupon_code)),'');
    if new.coupon_code is null then return new; end if;
    if new.coupon_code ~ '^[A-Z]' then
      select discount_type,discount into new.coupon_type,new.coupon_amount from public.website_coupons
        where code=new.coupon_code and published and uses<max_uses
          and valid_through>=(clock_timestamp() at time zone 'America/New_York')::date for update;
      if not found then raise exception 'CR8_INVALID_COUPON'; end if;
      return new;
    end if;
    select * into c from public.coupons where code=new.coupon_code and not paused
      and redeemed_at is null and expires_at>clock_timestamp()
      and (max_uses is null or uses<max_uses) for update;
    if not found or customer is null or customer='' then raise exception 'CR8_INVALID_COUPON'; end if;
    new.coupon_type:=c.discount_type;
    new.coupon_amount:=c.discount;
    if c.shared then
      select lead into new.coupon_estimate_id from cr8_internal.email_recipients
        where code=c.code and address=customer and uses<c.per_customer for update;
      if not found then raise exception 'CR8_INVALID_COUPON'; end if;
    else
      if c.email is distinct from customer then raise exception 'CR8_INVALID_COUPON'; end if;
      new.coupon_estimate_id:=coalesce(c.estimate_id,c.email_lead_id);
    end if;
  elsif new.coupon_code ~ '^[A-Z]' then
    update public.website_coupons set uses=uses+1 where code=new.coupon_code and published and uses<max_uses;
    if not found then raise exception 'CR8_INVALID_COUPON'; end if;
  elsif new.coupon_code is not null then
    -- An ignored insert (duplicate time slot) must never consume the code.
    update public.coupons set uses=uses+1,
      redeemed_at=case when not shared then clock_timestamp() end
      where code=new.coupon_code and not paused and redeemed_at is null and expires_at>clock_timestamp()
        and (max_uses is null or uses<max_uses) returning * into c;
    if not found then raise exception 'CR8_INVALID_COUPON'; end if;
    if c.shared then
      update cr8_internal.email_recipients set uses=uses+1
        where code=c.code and address=customer and uses<c.per_customer;
    end if;
    if not found then raise exception 'CR8_INVALID_COUPON'; end if;
  end if;
  return new;
end $$;
notify pgrst,'reload schema';
commit;
