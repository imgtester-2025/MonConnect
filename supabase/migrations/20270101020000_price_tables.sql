-- Package tables on business pages: packages across the top, what each includes down the side.
--
--   * Part of the `tailored_page` feature, so the plan tables decide who has it. When a plan is reduced
--     nothing is deleted: the tables stop being public until the feature returns.
--   * `rows` is [{"label": text, "strong": boolean, "cells": [text, ...]}], one cell for each column. A tick is
--     stored as "✓" and "not included" as "". Mirrors src/lib/business/price-tables.ts.

create or replace function app.price_table_ok(p_columns text[], p_rows jsonb) returns boolean
language plpgsql immutable as $$
declare
  r jsonb;
begin
  if cardinality(p_columns) not between 1 and 6 or not app.short_lines(p_columns, 6, 40)
     or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) not between 1 and 40 then
    return false;
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(r) <> 'object' or r - array['label', 'strong', 'cells'] <> '{}'::jsonb
       or jsonb_typeof(r -> 'label') is distinct from 'string' or char_length(trim(r ->> 'label')) not between 1 and 120
       or jsonb_typeof(r -> 'strong') is distinct from 'boolean' or jsonb_typeof(r -> 'cells') is distinct from 'array' then
      return false;
    end if;
    if jsonb_array_length(r -> 'cells') <> cardinality(p_columns)
       or exists (select 1 from jsonb_array_elements(r -> 'cells') c
                   where jsonb_typeof(c.value) <> 'string' or char_length(c.value #>> '{}') > 80) then
      return false;
    end if;
  end loop;
  return true;
end $$;

create table public.business_price_tables (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations (id) on delete cascade,
  title text check (title is null or char_length(trim(title)) between 1 and 80),
  columns text[] not null,
  rows jsonb not null,
  note text check (note is null or char_length(trim(note)) between 1 and 600),
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  constraint price_table_shape check (app.price_table_ok(columns, rows))
);
create index business_price_tables_org_idx on public.business_price_tables (organisation_id, position);

create or replace function app.check_price_table() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not app.org_has(new.organisation_id, 'tailored_page') then
    raise exception 'This needs the % plan or above', app.plan_with('tailored_page') using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' and (select count(*) from business_price_tables where organisation_id = new.organisation_id) >= 6 then
    raise exception 'A page can have up to 6 tables' using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger business_price_tables_check before insert or update on public.business_price_tables
  for each row execute function app.check_price_table();
create trigger business_price_tables_active_member before insert or update on public.business_price_tables
  for each row execute function app.guard_active_member();

alter table public.business_price_tables enable row level security;
create policy business_price_tables_read on public.business_price_tables for select
  using (app.org_editor(organisation_id) or app.is_staff()
         or (app.org_has(organisation_id, 'tailored_page') and exists (select 1 from organisations o where o.id = organisation_id)));
create policy business_price_tables_write on public.business_price_tables for all to authenticated
  using (app.org_editor(organisation_id)) with check (app.org_editor(organisation_id));

revoke all on public.business_price_tables from anon, authenticated;
grant select on public.business_price_tables to anon, authenticated;
grant insert, update, delete on public.business_price_tables to authenticated;
