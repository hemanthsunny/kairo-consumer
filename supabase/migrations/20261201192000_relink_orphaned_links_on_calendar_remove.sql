-- When a calendar is removed and the person still has another calendar connected, move their links
-- that just lost their calendar onto it straight away (preferring the one matching their sign-in email).
-- Runs after the foreign key has set links.write_calendar_id to null.
create or replace function public.relink_links_after_calendar_removed() returns trigger
language plpgsql security definer set search_path = '' as $$
declare fallback uuid;
begin
  select c.id into fallback
  from public.calendars c
  join public.connected_accounts a on a.id = c.account_id
  left join public.profiles p on p.id = c.user_id
  where c.user_id = old.user_id and c.can_write and a.status <> 'revoked'
  order by (a.email = p.email) desc, a.created_at
  limit 1;
  if fallback is not null then
    update public.links set write_calendar_id = fallback
    where user_id = old.user_id and write_calendar_id is null;
  end if;
  return old;
end $$;

revoke all on function public.relink_links_after_calendar_removed() from public, anon, authenticated;

drop trigger if exists calendars_relink_after_remove on public.calendars;
create trigger calendars_relink_after_remove
after delete on public.calendars
for each row execute function public.relink_links_after_calendar_removed();
