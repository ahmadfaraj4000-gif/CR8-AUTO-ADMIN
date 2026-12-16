begin;
alter table public.estimate_leads add column if not exists status_before_archive text;

-- Keep the old status even when an estimate is archived using the status dropdown.
create or replace function cr8_internal.remember_estimate_status() returns trigger
language plpgsql set search_path='' as $$
begin
  if new.status='archived' and old.status is distinct from 'archived' then
    new.status_before_archive := coalesce(old.status,'new');
  end if;
  return new;
end $$;
create or replace trigger cr8_remember_estimate_status before update of status on public.estimate_leads
for each row execute function cr8_internal.remember_estimate_status();

-- This path is specific to appointment cleanup. Explicit master-customer deletion stays separate.
create or replace function public.cr8_remove_appointments(p_ids uuid[], p_past_only boolean default true)
returns integer language plpgsql security definer set search_path='' as $$
declare
  b public.bookings%rowtype;
  removed integer := 0;
begin
  perform cr8_internal.require_admin();
  if not coalesce(p_past_only,true) and cardinality(p_ids) <> 1 then
    raise exception 'Only past appointments can be removed in bulk';
  end if;
  for b in select * from public.bookings where id=any(p_ids) order by id for update loop
    if coalesce(p_past_only,true) and b.appointment_date >= (now() at time zone 'America/New_York')::date then
      raise exception 'Appointment date changed. Refresh and select past appointments again.';
    end if;
    perform pg_advisory_xact_lock(846251931);
    insert into public.customers(name,phone,email,vehicle,source)
    select b.name,b.phone,b.email,b.vehicle,'appointment'
    where not exists (
      select 1 from public.customers c
      where lower(trim(c.name))=lower(trim(b.name))
        and coalesce(c.phone,'')=coalesce(b.phone,'')
        and lower(coalesce(c.email,''))=lower(coalesce(b.email,''))
        and lower(coalesce(c.vehicle,''))=lower(coalesce(b.vehicle,''))
    );
    perform public.cr8_delete_record('appointment',b.id);
    removed := removed+1;
  end loop;
  return removed;
end $$;
revoke all on function public.cr8_remove_appointments(uuid[],boolean) from public,anon;
grant execute on function public.cr8_remove_appointments(uuid[],boolean) to authenticated;
notify pgrst,'reload schema';
commit;
