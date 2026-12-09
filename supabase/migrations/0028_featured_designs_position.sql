-- The homepage's featured picks get an explicit order (2026-12-09, Aaron: a way to reorder them
-- from the gallery's Featured tab). Until now they showed in the order they were picked
-- (created_at), which the client cannot change.
--
-- Additive and safe to apply ahead of the frontend: an older bundle still orders by created_at
-- and never reads `position`.

alter table public.featured_designs add column position integer;

-- Existing picks keep the order they already show in.
update public.featured_designs f
set position = o.n
from (select design_id, row_number() over (order by created_at) as n from public.featured_designs) o
where f.design_id = o.design_id;

-- A new pick goes to the end. Done in the existing insert trigger (security definer), so the
-- client still inserts design_id alone.
create or replace function public.check_featured_design()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.featured_designs) >= 8 then
    raise exception 'At most 8 designs can be featured.' using errcode = 'check_violation';
  end if;
  if not exists (
    select 1 from public.designs
    where id = new.design_id and is_public and kind = 'image'
  ) then
    raise exception 'Only a public image can be featured.' using errcode = 'check_violation';
  end if;
  new.position := coalesce((select max(position) from public.featured_designs), 0) + 1;
  return new;
end;
$$;

revoke execute on function public.check_featured_design() from public, anon, authenticated;

-- Reordering: an admin may rewrite `position` and nothing else (0022's rule -- exactly the
-- columns the client writes).
create policy "Admins can reorder featured designs"
  on public.featured_designs for update to authenticated
  using (exists (select 1 from public.profiles where id = (select auth.uid()) and is_admin))
  with check (exists (select 1 from public.profiles where id = (select auth.uid()) and is_admin));

grant update (position) on public.featured_designs to authenticated;
