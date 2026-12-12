-- ═══════════════════════════════════════════════════════════════════════════
-- Deal Suite · Funder matching rules and readiness retainers
-- Run in Supabase → SQL Editor after dashboard.sql. Paste the whole file.
-- Safe to re-run.
--
--   · Funder rules: each funder is on the fast track (decides mainly on bank
--     statements, e.g. Merchant Capital up to R5m) or the structured route
--     (banks and institutions that need financials, security and structuring).
--     Pass/fail checks and the documents each funder decides on are stored per
--     funder. The panel is seeded with STARTING ASSUMPTIONS (ticket sizes and
--     documents) marked "not confirmed" until someone checks them.
--   · Retainers: a monthly bank of billable hours for readiness work, paid in
--     advance. Unused hours roll over for one month, then expire. Hours beyond
--     the bank are billed as overage, up to an agreed cap. Retainer fees paid
--     are credited against the success fee, capped at 15% of the success fee.
--   · Time log: hours per deal, per gap, billable or not.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── 1. Funder rules ────────────────────────────────────────────────────────
alter table funders add column if not exists route text check (route in ('fast_track', 'structured'));
alter table funders add column if not exists min_trading_months integer check (min_trading_months >= 0);
alter table funders add column if not exists min_monthly_turnover numeric(16,2) check (min_monthly_turnover >= 0);
alter table funders add column if not exists max_rd_count integer check (max_rd_count >= 0);
alter table funders add column if not exists statement_months integer check (statement_months between 1 and 24);
alter table funders add column if not exists security_required boolean;
alter table funders add column if not exists turnaround_days integer check (turnaround_days >= 0);
alter table funders add column if not exists criteria_confirmed boolean not null default false;

-- Starting assumptions, only where nothing has been filled in yet.
-- Document codes: bank_statements, afs, mgmt_accounts, projections, security,
-- valuation, tax_clearance, bbbee, rental_schedule
with seed(name, route, min_amount, max_amount, docs, statement_months, security_required) as (
  values
    ('merchant capital',          'fast_track', null::numeric, 5000000::numeric,  array['bank_statements'], 6, false),
    ('lulalend',                  'fast_track', null,          5000000,           array['bank_statements'], 6, false),
    ('genfin',                    'fast_track', null,          5000000,           array['bank_statements'], 6, false),
    ('business partners limited', 'structured', 500000,        50000000,          array['afs', 'mgmt_accounts', 'projections', 'security', 'bank_statements'], 6, true),
    ('investec',                  'structured', 5000000,       null,              array['afs', 'mgmt_accounts', 'projections', 'security', 'tax_clearance'], null, true),
    ('tuhf',                      'structured', null,          null,              array['valuation', 'rental_schedule', 'afs', 'security'], null, true),
    ('pegasus capital',           'structured', null,          null,              array['afs', 'mgmt_accounts', 'bank_statements'], 6, null),
    ('standard bank',             'structured', null,          null,              array['afs', 'mgmt_accounts', 'projections', 'security', 'tax_clearance'], null, true)
)
update funders f
   set route = s.route,
       min_amount = coalesce(f.min_amount, s.min_amount),
       max_amount = coalesce(f.max_amount, s.max_amount),
       required_docs = case when coalesce(array_length(f.required_docs, 1), 0) = 0 then s.docs else f.required_docs end,
       statement_months = coalesce(f.statement_months, s.statement_months),
       security_required = coalesce(f.security_required, s.security_required)
  from seed s
 where lower(f.name) = s.name and f.route is null;

-- ── 2. Fee kinds for retainers ─────────────────────────────────────────────
alter table fees drop constraint if exists fees_kind_check;
alter table fees add constraint fees_kind_check
  check (kind in ('commitment', 'milestone', 'diagnostic', 'other', 'retainer', 'overage'));
alter table fees add column if not exists period_month date;   -- first day of the month a retainer line covers
create unique index if not exists fees_one_per_month
  on fees (deal_id, kind, period_month) where kind in ('retainer', 'overage');

-- ── 3. Retainers ───────────────────────────────────────────────────────────
create table if not exists retainers (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references orgs(id) on delete cascade,
  deal_id             uuid not null references deals(id) on delete cascade,
  status              text not null default 'proposed' check (status in ('proposed', 'active', 'ended')),
  hours_per_month     numeric(6,1) not null check (hours_per_month > 0),
  hourly_rate         numeric(10,2) not null default 1450 check (hourly_rate > 0),
  admin_pct           numeric(5,3) not null default 0.10 check (admin_pct >= 0),
  min_term_months     integer not null default 3 check (min_term_months >= 1),
  rollover_months     integer not null default 1 check (rollover_months between 0 and 3),
  overage_cap_hours   numeric(6,1) check (overage_cap_hours >= 0),
  success_credit_pct  numeric(5,2) not null default 15 check (success_credit_pct between 0 and 100),
  start_on            date,
  end_on              date,
  notes               text,
  created_by          uuid references members(id) default current_member(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (status = 'proposed' or start_on is not null)
);
create unique index if not exists retainers_one_open on retainers (deal_id) where status <> 'ended';
drop trigger if exists trg_retainers_touch on retainers;
create trigger trg_retainers_touch before update on retainers
  for each row execute function touch_updated_at();

create table if not exists time_entries (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null references orgs(id) on delete cascade,
  deal_id      uuid not null references deals(id) on delete cascade,
  retainer_id  uuid references retainers(id) on delete set null,
  member_id    uuid references members(id) default current_member(),
  worked_on    date not null default current_date,
  hours        numeric(5,2) not null check (hours > 0 and hours <= 24),
  description  text not null,
  gap_code     text,                      -- readiness gap the work closes, e.g. GAP-MGMT-STALE
  billable     boolean not null default true,
  created_at   timestamptz not null default now()
);
create index if not exists time_entries_deal_idx on time_entries (deal_id, worked_on);

alter table retainers enable row level security;
alter table time_entries enable row level security;
drop policy if exists org_isolation on retainers;
create policy org_isolation on retainers for all to authenticated
  using (org_id = current_org()) with check (org_id = current_org());
drop policy if exists org_isolation on time_entries;
create policy org_isolation on time_entries for all to authenticated
  using (org_id = current_org()) with check (org_id = current_org());

grant select, insert, update on retainers to authenticated;
grant select, insert, delete on time_entries to authenticated;

-- Audit retainer changes (time entries are many and small, so they aren't logged)
drop trigger if exists trg_retainers_audit on retainers;
create trigger trg_retainers_audit after insert or update or delete on retainers
  for each row execute function log_change();
