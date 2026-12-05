-- Move historical form submissions with their original IDs and full booking data.
begin;
alter table public.estimate_leads disable trigger notify_cr8_new_estimate_lead;
with moved as (
  delete from public.bookings where lower(trim(appointment_time)) = 'estimate request' returning *
)
insert into public.estimate_leads(id,name,phone,email,vehicle,damage_type,description,status,created_at,created_source,ai_result)
select id,name,phone,email,coalesce(nullif(vehicle,''),substring(notes from 'Vehicle: ([^\n]+)')),
  regexp_replace(service,'^ESTIMATE [—-] ',''),notes,
  case when status in ('contacted','follow_up_needed','archived') then status
       when status in ('completed','cancelled') then 'archived' else 'new' end,
  created_at,'legacy_estimate_request',jsonb_build_object('legacy_booking',to_jsonb(moved))
from moved;
alter table public.estimate_leads enable trigger notify_cr8_new_estimate_lead;
alter table public.bookings drop constraint if exists cr8_scheduled_bookings_only;
alter table public.bookings add constraint cr8_scheduled_bookings_only check (lower(trim(appointment_time)) <> 'estimate request');

create or replace function public.cr8_convert_estimate(p_id uuid,p_day date,p_notes text,p_time text)
returns void language plpgsql security invoker set search_path = '' as $$
declare lead public.estimate_leads;
begin
  if p_day is null or p_time is null or p_time !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
    raise exception 'Choose a date and time';
  end if;
  select * into strict lead from public.estimate_leads where id=p_id for update;
  insert into public.bookings(id,name,phone,email,vehicle,service,appointment_date,appointment_time,notes,status,created_source)
  values(lead.id,coalesce(nullif(lead.name,''),'Estimate Lead'),coalesce(lead.phone,''),coalesce(lead.email,''),
    coalesce(lead.vehicle,''),'Online Photo Estimate - ' || coalesce(nullif(lead.damage_area,''),nullif(lead.damage_type,''),'Collision Review'),
    p_day,p_time,p_notes,'new','estimate_lead');
  delete from public.estimate_leads where id=p_id;
  if not found then raise exception 'Cannot remove the converted estimate'; end if;
end $$;

revoke all on function public.cr8_convert_estimate(uuid,date,text,text) from public,anon;
grant execute on function public.cr8_convert_estimate(uuid,date,text,text) to authenticated;
commit;
