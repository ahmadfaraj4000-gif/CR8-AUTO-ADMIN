begin;
create table if not exists cr8_internal.email_attempts (
  event_key text primary key,
  reserved_at timestamptz not null default clock_timestamp()
);
alter table cr8_internal.email_attempts enable row level security;
revoke all on cr8_internal.email_attempts from public, anon, authenticated;

-- Cap all three workflows together. Count attempts even on uncertain network outcomes.
create or replace function public.reserve_cr8_email(event_key text)
returns text language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(846251930);
  if exists(select 1 from cr8_internal.email_attempts a where a.event_key=$1) then
    return 'duplicate';
  end if;
  delete from cr8_internal.email_attempts where reserved_at < clock_timestamp()-interval '30 days';
  if (select count(*) from cr8_internal.email_attempts
      where reserved_at >= clock_timestamp()-interval '24 hours') >= 300 then
    return 'limit';
  end if;
  insert into cr8_internal.email_attempts(event_key) values ($1);
  return 'reserved';
end $$;
revoke all on function public.reserve_cr8_email(text) from public, anon, authenticated;
grant execute on function public.reserve_cr8_email(text) to service_role;
commit;
