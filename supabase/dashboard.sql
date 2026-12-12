-- ═══════════════════════════════════════════════════════════════════════════
-- Deal Suite · Dashboard
-- Run in Supabase → SQL Editor after transaction_summary.sql. Paste the whole
-- file. Safe to re-run.
--
--   · deals.closed_on: the date a deal was funded, declined or withdrawn, so
--     "capital raised this quarter" is exact. Set automatically when the
--     outcome changes; cleared if a deal is reopened. Existing closed deals are
--     backfilled from their stage history.
--   · Stage odds for expected fees, one setting per org:
--     Lead 10%, Intake 20%, Due Diligence 40%, Credit Committee 60%,
--     Lender Placement 80%.
-- ═══════════════════════════════════════════════════════════════════════════

alter table deals add column if not exists closed_on date;

create or replace function set_deal_closed_on() returns trigger
language plpgsql as $$
begin
  if new.outcome = 'In Progress' then
    new.closed_on := null;
  elsif new.outcome is distinct from old.outcome or new.closed_on is null then
    new.closed_on := coalesce(new.closed_on, current_date);
  end if;
  return new;
end $$;

drop trigger if exists trg_deals_closed_on on deals;
create trigger trg_deals_closed_on before update of outcome, closed_on on deals
  for each row execute function set_deal_closed_on();

-- New deals entered as already closed
create or replace function set_deal_closed_on_insert() returns trigger
language plpgsql as $$
begin
  if new.outcome <> 'In Progress' and new.closed_on is null then
    new.closed_on := current_date;
  end if;
  return new;
end $$;

drop trigger if exists trg_deals_closed_on_ins on deals;
create trigger trg_deals_closed_on_ins before insert on deals
  for each row execute function set_deal_closed_on_insert();

-- Backfill: when the deal reached Closed, else its last update
update deals d
   set closed_on = coalesce(
         (select min(h.changed_at)::date from deal_stage_history h
           where h.deal_id = d.id and h.to_stage = 'Closed'),
         d.updated_at::date)
 where d.outcome <> 'In Progress' and d.closed_on is null;

grant update (closed_on) on deals to authenticated;

-- ── Stage odds ─────────────────────────────────────────────────────────────
alter table org_settings add column if not exists stage_odds jsonb not null
  default '{"Lead": 10, "Intake": 20, "Due Diligence": 40, "Credit Committee": 60, "Lender Placement": 80}'::jsonb;
