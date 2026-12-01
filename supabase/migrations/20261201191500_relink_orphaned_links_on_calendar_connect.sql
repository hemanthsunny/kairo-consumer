-- When a calendar is removed, links.write_calendar_id becomes null (on delete set null) and bookings
-- through that link get no calendar event, invite or Meet link. When the person connects a calendar
-- again, point any of their links that have no calendar at the new one.
create or replace function public.relink_orphaned_links() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.can_write then
    update public.links set write_calendar_id = new.id
    where user_id = new.user_id and write_calendar_id is null;
  end if;
  return new;
end $$;

revoke all on function public.relink_orphaned_links() from public, anon, authenticated;

drop trigger if exists calendars_relink_orphaned_links on public.calendars;
create trigger calendars_relink_orphaned_links
after insert on public.calendars
for each row execute function public.relink_orphaned_links();
