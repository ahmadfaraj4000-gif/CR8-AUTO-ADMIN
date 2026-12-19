begin;
alter table public.coupons add column batch_id uuid;
create index coupons_batch_idx on public.coupons(batch_id) where batch_id is not null;

create function public.issue_coupon_batch(request_id uuid, recipients text[], quantity integer,
  kind text, amount numeric, valid_through date)
returns setof public.coupons language plpgsql security definer set search_path='' as $$
declare
  address text;
  created public.coupons;
  addresses text[];
begin
  if not exists (select 1 from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner')) then
    raise exception 'Admin access required' using errcode='42501';
  end if;
  if request_id is null or coalesce(quantity,0) not between 1 and 500 or
     coalesce(cardinality(recipients),0) not between 1 and 500 then
    raise exception 'Generate between 1 and 500 codes at a time';
  end if;
  select array_agg(distinct lower(trim(coalesce(e,'')))) into addresses from unnest(recipients) e;
  if cardinality(addresses)*quantity > 500 then raise exception 'Maximum 500 codes per batch'; end if;
  -- Serialize retries so a lost response never issues the same request twice.
  perform pg_advisory_xact_lock(hashtextextended(request_id::text,0));
  if not exists (select 1 from public.coupons where batch_id=request_id) then
    foreach address in array addresses loop
      if length(address)>254 or address !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$' then
        raise exception 'Check the recipient email addresses';
      end if;
      for n in 1..quantity loop
        created := public.save_coupon(kind,amount,valid_through,address);
        update public.coupons set batch_id=request_id where code=created.code;
      end loop;
    end loop;
  end if;
  return query select * from public.coupons where batch_id=request_id order by email,code;
end $$;
revoke all on function public.issue_coupon_batch(uuid,text[],integer,text,numeric,date) from public,anon;
grant execute on function public.issue_coupon_batch(uuid,text[],integer,text,numeric,date) to authenticated;
notify pgrst,'reload schema';
commit;
