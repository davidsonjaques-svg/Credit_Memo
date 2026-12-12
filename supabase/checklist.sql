-- ═══════════════════════════════════════════════════════════════════════════
-- Deal Suite · Documents checklist and verification pack
-- Run in Supabase → SQL Editor after matching_retainer.sql. Paste the whole
-- file. Safe to re-run.
--
--   · A standard documents checklist for banks and investment funding
--     companies, plus extra items by deal type (property finance,
--     acquisitions and buy-outs, term finance).
--   · It starts automatically when a deal moves into Due Diligence, or from
--     the "Start checklist" button on the deal file.
--   · Each item is outstanding, requested, received, checked, or not
--     applicable (with a reason), with dates, files, notes and who checked it.
--   · The deal can only move to Lender Placement once everything the chosen
--     lender needs is in (checked in the app; approvers can override with a
--     recorded reason).
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Templates (one set per org, editable later) ────────────────────────────
create table if not exists doc_checklist_templates (
  org_id          uuid not null references orgs(id) on delete cascade,
  code            text not null,
  product_group   text not null check (product_group in ('standard', 'property', 'acquisition', 'term')),
  label           text not null,
  hint            text,
  repeat_kind     text not null default 'once' check (repeat_kind in ('once', 'years3', 'surety')),
  months_required integer check (months_required between 1 and 24),
  doc_code        text,      -- matches the funder document codes, for funder matching
  doc_type        text not null default 'OTHER' check (doc_type in ('AFS', 'MGMT_ACCOUNTS', 'BANK_STATEMENT', 'OTHER')),
  sort            integer not null,
  active          boolean not null default true,
  primary key (org_id, code)
);

insert into doc_checklist_templates (org_id, code, product_group, label, hint, repeat_kind, months_required, doc_code, doc_type, sort)
select o.id, t.code, t.grp, t.label, t.hint, t.rep, t.months, t.doc_code, t.doc_type, t.sort
  from orgs o
 cross join (values
  ('afs',                'standard',    'Audited or annual financial statements', 'Last three financial years', 'years3', null::int, 'afs', 'AFS', 10),
  ('mgmt_accounts',      'standard',    'Management accounts', 'Needed if the latest financial statements are more than six months old', 'once', null, 'mgmt_accounts', 'MGMT_ACCOUNTS', 20),
  ('age_analysis',       'standard',    'Debtors'' and creditors'' age analysis', 'Three months', 'once', 3, null, 'OTHER', 30),
  ('bank_statements',    'standard',    'Business bank statements', 'Six months', 'once', 6, 'bank_statements', 'BANK_STATEMENT', 40),
  ('business_profile',   'standard',    'Business profile', 'Overview of operations, ownership structure, products and services, and key customers', 'once', null, null, 'OTHER', 50),
  ('contracts',          'standard',    'Material contracts, agreements or purchase orders', 'Where applicable', 'once', null, null, 'OTHER', 60),
  ('surety_bs',          'standard',    'Sureties'' personal balance sheets', 'One for each surety', 'surety', null, null, 'OTHER', 70),
  ('valuation',          'standard',    'Asset or property valuations', 'Latest valuation, where applicable', 'once', null, 'valuation', 'OTHER', 80),
  ('title_deed',         'property',    'Title deed', null, 'once', null, null, 'OTHER', 110),
  ('otp',                'property',    'Offer to purchase or sale agreement', null, 'once', null, null, 'OTHER', 120),
  ('leases',             'property',    'Leases and rental schedule', 'Current leases and a schedule of rentals', 'once', null, 'rental_schedule', 'OTHER', 130),
  ('sale_agreement',     'acquisition', 'Sale agreement or heads of terms', null, 'once', null, null, 'OTHER', 210),
  ('target_financials',  'acquisition', 'Target company''s financial statements', null, 'once', null, null, 'OTHER', 220),
  ('business_valuation', 'acquisition', 'Business valuation', null, 'once', null, null, 'OTHER', 230),
  ('funding_structure',  'acquisition', 'Funding structure', 'Sources and uses, and how the purchase price is funded', 'once', null, null, 'OTHER', 240),
  ('projections',        'term',        'Cash flow projections', null, 'once', null, 'projections', 'OTHER', 310)
 ) as t(code, grp, label, hint, rep, months, doc_code, doc_type, sort)
on conflict (org_id, code) do nothing;

alter table doc_checklist_templates enable row level security;
drop policy if exists org_isolation on doc_checklist_templates;
create policy org_isolation on doc_checklist_templates for all to authenticated
  using (org_id = current_org()) with check (org_id = current_org());
grant select on doc_checklist_templates to authenticated;

-- ── Checklist items per deal ───────────────────────────────────────────────
create table if not exists doc_checklist_items (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references orgs(id) on delete cascade,
  deal_id          uuid not null references deals(id) on delete cascade,
  template_code    text not null,
  product_group    text not null,
  label            text not null,
  hint             text,
  period_label     text not null default '',   -- 'Latest year', 'Surety 1: J Smith', …
  months_required  integer,
  months_received  text[] not null default '{}', -- 'YYYY-MM'
  doc_code         text,
  doc_type         text not null default 'OTHER',
  required         boolean not null default true,
  sort             integer not null default 0,
  status           text not null default 'outstanding'
                   check (status in ('outstanding', 'requested', 'received', 'checked', 'na')),
  requested_on     date,
  received_on      date,
  checked_by       uuid references members(id),
  checked_at       timestamptz,
  na_reason        text,
  note             text,
  document_ids     uuid[] not null default '{}',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (deal_id, template_code, period_label),
  check (status <> 'na' or coalesce(trim(na_reason), '') <> '')
);
create index if not exists doc_checklist_items_deal_idx on doc_checklist_items (deal_id, sort);

drop trigger if exists trg_doc_checklist_touch on doc_checklist_items;
create trigger trg_doc_checklist_touch before update on doc_checklist_items
  for each row execute function touch_updated_at();

alter table doc_checklist_items enable row level security;
drop policy if exists org_isolation on doc_checklist_items;
create policy org_isolation on doc_checklist_items for all to authenticated
  using (org_id = current_org()) with check (org_id = current_org());
grant select, insert, update, delete on doc_checklist_items to authenticated;

drop trigger if exists trg_doc_checklist_audit on doc_checklist_items;
create trigger trg_doc_checklist_audit after update or delete on doc_checklist_items
  for each row execute function log_change();

-- ── Groups that apply to a product ─────────────────────────────────────────
create or replace function checklist_groups_for(p_product text) returns text[]
language sql immutable as $$
  select array_remove(array[
    'standard',
    case when p_product ~* '(property|development)' then 'property' end,
    case when p_product ~* '(acqui|buy-?out|\mmbo\M|\mmbi\M)' then 'acquisition' end,
    case when p_product ~* 'term' then 'term' end
  ], null)
$$;

-- ── Start (or extend) a deal's checklist ───────────────────────────────────
-- Adds every template item for the given groups that isn't on the deal yet.
-- p_groups null = the groups that fit the deal's product.
create or replace function start_doc_checklist(p_deal uuid, p_groups text[] default null)
returns integer
language plpgsql security invoker set search_path = public as $$
declare
  v_org     uuid;
  v_product text;
  v_groups  text[];
  v_count   integer;
begin
  select org_id, product into v_org, v_product from deals where id = p_deal;
  if v_org is null then
    raise exception 'Deal not found' using errcode = 'no_data_found';
  end if;
  v_groups := coalesce(p_groups, checklist_groups_for(coalesce(v_product, '')));
  if not 'standard' = any(v_groups) then
    v_groups := array_append(v_groups, 'standard');
  end if;

  insert into doc_checklist_items (org_id, deal_id, template_code, product_group, label, hint, period_label,
                                   months_required, doc_code, doc_type, sort)
  select v_org, p_deal, t.code, t.product_group, t.label, t.hint, p.period_label,
         t.months_required, t.doc_code, t.doc_type, t.sort + p.n
    from doc_checklist_templates t
   cross join lateral (
     select * from (values ('Latest year', 0), ('Prior year', 1), ('Two years prior', 2)) y(period_label, n)
      where t.repeat_kind = 'years3'
     union all select 'Surety 1', 0 where t.repeat_kind = 'surety'
     union all select '', 0 where t.repeat_kind = 'once'
   ) p
   where t.org_id = v_org and t.active and t.product_group = any(v_groups)
  on conflict (deal_id, template_code, period_label) do nothing;
  get diagnostics v_count = row_count;

  if v_count > 0 then
    insert into activity_log (org_id, deal_id, action, detail)
    values (v_org, p_deal, 'checklist.started', jsonb_build_object('items', v_count, 'groups', v_groups));
  end if;
  return v_count;
end $$;
grant execute on function start_doc_checklist(uuid, text[]) to authenticated;
grant execute on function checklist_groups_for(text) to authenticated;

-- ── Start automatically when a deal moves into Due Diligence ───────────────
create or replace function auto_start_doc_checklist() returns trigger
language plpgsql as $$
begin
  if new.stage = 'Due Diligence' and old.stage is distinct from new.stage then
    perform start_doc_checklist(new.id, null);
  end if;
  return null;
end $$;

drop trigger if exists trg_deals_checklist on deals;
create trigger trg_deals_checklist after update of stage on deals
  for each row execute function auto_start_doc_checklist();
