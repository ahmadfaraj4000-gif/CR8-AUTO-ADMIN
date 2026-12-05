begin;

create schema if not exists cr8_internal;
revoke all on schema cr8_internal from public, anon, authenticated;

-- Ownership survives edits to the free-text appointment notes.
create table if not exists cr8_internal.booking_photos (
  booking_id uuid primary key references public.bookings(id) on delete cascade,
  folder uuid not null unique
);
create table if not exists cr8_internal.photo_cleanup (folder uuid primary key);

-- Recover legacy conversions from the original shop-generated notes. Ignore
-- links to folders still owned by an estimate and ambiguous shared folders.
with candidates as (
  select distinct b.id, (m.path)[1]::uuid as folder
  from public.bookings b
  cross join lateral regexp_matches(b.notes,
    '(?:^|\n)Photo URLs: https://llrjzyhdphitrjzbstoq\.supabase\.co/storage/v1/object/public/estimate-lead-photos/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/', 'g') as m(path)
  where b.created_source = 'estimate_lead' and b.notes like 'Converted from online photo estimate submission.%'
), unique_folders as (
  select folder from candidates group by folder having count(*) = 1
)
insert into cr8_internal.booking_photos
select c.id,c.folder from candidates c join unique_folders using(folder)
where not exists (select 1 from public.estimate_leads e where e.id = c.folder)
on conflict do nothing;

create or replace function cr8_internal.require_admin() returns void
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.profiles where id=auth.uid() and active and lower(role) in ('admin','owner')) then
    raise exception 'An active admin or owner account is required' using errcode='42501';
  end if;
end $$;

-- Capture ownership only for a staff conversion of an existing estimate.
create or replace function cr8_internal.track_conversion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.created_source='estimate_lead' and auth.uid() is not null
     and exists (select 1 from public.profiles where id=auth.uid() and active and lower(role)<>'viewer')
     and exists (select 1 from public.estimate_leads where id=new.id) then
    insert into cr8_internal.booking_photos values(new.id,new.id);
  end if;
  return new;
end $$;
drop trigger if exists cr8_track_conversion on public.bookings;
create trigger cr8_track_conversion after insert on public.bookings for each row execute function cr8_internal.track_conversion();

-- Keep existing staff RLS for conversion. A slot collision or failed lead
-- deletion rolls the booking and its attachment ownership back together.
create or replace function public.cr8_convert_estimate(p_id uuid,p_day date,p_notes text)
returns void language plpgsql security invoker set search_path = '' as $$
declare lead public.estimate_leads;
begin
  select * into strict lead from public.estimate_leads where id=p_id for update;
  insert into public.bookings(id,name,phone,email,vehicle,service,appointment_date,appointment_time,notes,status,created_source)
  values(lead.id,coalesce(nullif(lead.name,''),'Estimate Lead'),coalesce(lead.phone,''),coalesce(lead.email,''),
    coalesce(lead.vehicle,''),'Online Photo Estimate - ' || coalesce(nullif(lead.damage_area,''),nullif(lead.damage_type,''),'Collision Review'),
    p_day,'09:00',p_notes,'new','estimate_lead');
  delete from public.estimate_leads where id=p_id;
  if not found then raise exception 'Cannot remove the converted estimate'; end if;
end $$;

create or replace function public.cr8_delete_record(p_kind text,p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare folder_id uuid;
begin
  perform cr8_internal.require_admin();
  if p_kind='estimate' then
    delete from public.estimate_leads where id=p_id returning id into folder_id;
  elsif p_kind='appointment' then
    perform 1 from public.bookings where id=p_id for update;
    if not found then return; end if;
    select folder into folder_id from cr8_internal.booking_photos where booking_id=p_id;
    delete from public.bookings where id=p_id;
  else
    raise exception 'Unknown record type';
  end if;
  if folder_id is not null then
    insert into cr8_internal.photo_cleanup values(folder_id) on conflict do nothing;
  end if;
end $$;

-- Delete files through the Storage API. The queue contains only folder IDs,
-- and survives a lost connection between the database and Storage calls.
create or replace function public.cr8_pending_record_photos()
returns text[] language plpgsql security definer set search_path = '' as $$
begin
  perform cr8_internal.require_admin();
  delete from cr8_internal.photo_cleanup q where not exists (
    select 1 from storage.objects o where o.bucket_id='estimate-lead-photos' and split_part(o.name,'/',1)=q.folder::text
  );
  return array(select o.name from storage.objects o join cr8_internal.photo_cleanup q
    on split_part(o.name,'/',1)=q.folder::text where o.bucket_id='estimate-lead-photos' order by o.name limit 100);
end $$;

revoke all on function public.cr8_delete_record(text,uuid), public.cr8_pending_record_photos(), public.cr8_convert_estimate(uuid,date,text) from public, anon;
grant execute on function public.cr8_delete_record(text,uuid), public.cr8_pending_record_photos(), public.cr8_convert_estimate(uuid,date,text) to authenticated;
notify pgrst,'reload schema';
commit;
