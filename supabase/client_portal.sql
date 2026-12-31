-- ═══════════════════════════════════════════════════════════════════════════
-- Deal Suite · Client portal (view only)
-- Run in Supabase → SQL Editor after checklist.sql. Paste the whole file.
-- Safe to re-run: it never deletes data.
--
--   client_updates   what the team has published to a client. Each row is a
--                    snapshot; the portal shows snapshots and nothing else, so
--                    a change in the Deal Suite reaches the client only when
--                    someone presses Publish. Rows can't be edited afterwards.
--   portal_access    which person may open which deal
--   portal_views     who opened which deal, and when
--
-- How clients are kept apart
--   · Portal logins are Supabase logins with no row in `members`, so
--     current_org() is null for them and every Deal Suite table is empty.
--   · They have no access to the three tables above either. They can only call
--     portal_deals() and portal_deal(), which return published fields for the
--     deals they were given, and only if they signed in with an emailed code.
-- ═══════════════════════════════════════════════════════════════════════════

-- ── Published updates ──────────────────────────────────────────────────────
create table if not exists client_updates (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references orgs(id) on delete cascade,
  deal_id        uuid not null references deals(id) on delete cascade,
  version        integer not null,
  title          text not null check (length(trim(title)) between 1 and 120),
  client_name    text not null,                 -- filled in from the deal
  amount         numeric(16,2) not null,        -- filled in from the deal
  lead_name      text,                          -- filled in from the deal
  lead_email     text,
  stage          text not null check (stage in
                 ('mandate','information','diligence','submitted','terms','approval','conditions','payout')),
  stage_dates    jsonb not null default '{}'    -- {"mandate": "2026-11-09", …}: done dates and targets
                 check (jsonb_typeof(stage_dates) = 'object'),
  holder         text not null check (holder in ('client','scaleforce','funder')),
  holder_since   date not null,
  client_due     date,
  documents      jsonb not null default '[]'    -- still needed: [{"name": "…", "hint": "…"}]
                 check (jsonb_typeof(documents) = 'array'),
  docs_received  integer not null default 0 check (docs_received >= 0),
  docs_total     integer not null default 0 check (docs_total >= docs_received),
  message        text not null check (length(trim(message)) between 1 and 2000),
  decline_shown  boolean not null default false, -- true = the publisher confirmed they phoned the client
  published_by   uuid references members(id),
  published_at   timestamptz not null default now(),
  unique (deal_id, version)
);

-- Returns the first funder named in a text, or null. Checks the whole panel by
-- name, plus the short name of any funder this deal has actually gone to.
create or replace function portal_funder_named(p_deal uuid, p_text text) returns text
language sql stable set search_path = public as $$
  with d as (select id, org_id, funder_id from deals where id = p_deal),
  f as (
    select fu.name,
           fu.id = d.funder_id
             or exists (select 1 from submissions s where s.deal_id = d.id and s.funder_id = fu.id) as used
    from funders fu join d on d.org_id = fu.org_id
  ),
  terms as (
    select name, name as term from f
    union all
    select name, trim(regexp_replace(name, '\s*(\(pty\))?\s*(limited|ltd)\.?$', '', 'i')) from f
    union all
    select name, 'BPL' from f where name ilike 'business partners%'
    union all
    select name, split_part(name, ' ', 1) from f
    where used and length(split_part(name, ' ', 1)) >= 4
      and lower(split_part(name, ' ', 1)) not in
          ('business','merchant','national','first','standard','capital','development',
           'industrial','south','african','private','bank','property','trade')
  )
  select name from terms
  where length(term) >= 3
    and p_text ~* ('\m' || regexp_replace(term, '([^[:alnum:][:space:]])', '\\\1', 'g') || '(?![[:alnum:]])')
  limit 1
$$;

create or replace function client_update_before_insert() returns trigger
language plpgsql set search_path = public as $$
declare
  v_deal   record;
  v_role   text;
  v_funder text;
begin
  -- Locks the deal so two people publishing at once get different versions
  perform 1 from deals where id = new.deal_id for update;
  select d.org_id, d.funding_required, c.legal_name, m.full_name, m.email
    into v_deal
    from deals d join clients c on c.id = d.client_id left join members m on m.id = d.owner_id
   where d.id = new.deal_id;
  if v_deal.org_id is null then
    raise exception 'Deal not found' using errcode = 'no_data_found';
  end if;

  select role into v_role from members where id = current_member();
  if v_role is null or v_role = 'viewer' then
    raise exception 'Viewers can''t publish to clients' using errcode = 'insufficient_privilege';
  end if;

  v_funder := portal_funder_named(new.deal_id, concat_ws(' ', new.title, new.message, new.documents::text));
  if v_funder is not null then
    raise exception 'This names a funder (%)', v_funder using errcode = 'check_violation';
  end if;

  new.org_id       := v_deal.org_id;
  new.client_name  := v_deal.legal_name;
  new.amount       := v_deal.funding_required;
  new.lead_name    := v_deal.full_name;
  new.lead_email   := v_deal.email;
  new.published_by := current_member();
  new.published_at := now();
  select coalesce(max(version), 0) + 1 into new.version from client_updates where deal_id = new.deal_id;
  return new;
end $$;
drop trigger if exists trg_client_updates_before on client_updates;
create trigger trg_client_updates_before before insert on client_updates
  for each row execute function client_update_before_insert();

create or replace function client_update_after_insert() returns trigger
language plpgsql set search_path = public as $$
begin
  insert into activity_log (org_id, deal_id, action, detail)
  values (new.org_id, new.deal_id, 'client_update.published',
          jsonb_build_object('version', new.version, 'stage', new.stage, 'decline_shown', new.decline_shown));
  return null;
end $$;
drop trigger if exists trg_client_updates_after on client_updates;
create trigger trg_client_updates_after after insert on client_updates
  for each row execute function client_update_after_insert();

-- ── Who may open which deal ────────────────────────────────────────────────
create table if not exists portal_access (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references orgs(id) on delete cascade,
  deal_id     uuid not null references deals(id) on delete cascade,
  full_name   text not null check (length(trim(full_name)) between 1 and 120),
  email       text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  user_id     uuid references auth.users(id) on delete set null,  -- set only by link_portal_logins()
  created_by  uuid references members(id),
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  unique (deal_id, email)
);
create index if not exists portal_access_user_idx on portal_access (user_id) where revoked_at is null;

create or replace function portal_access_before_write() returns trigger
language plpgsql set search_path = public as $$
declare v_role text;
begin
  select role into v_role from members where id = current_member();
  if v_role is null or v_role = 'viewer' then
    raise exception 'Viewers can''t change client access' using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'INSERT' then
    select org_id into new.org_id from deals where id = new.deal_id;
    new.email      := lower(trim(new.email));
    new.created_by := current_member();
  end if;
  insert into activity_log (org_id, deal_id, action, detail)
  values (new.org_id, new.deal_id,
          case when new.revoked_at is null then 'portal_access.given' else 'portal_access.removed' end,
          jsonb_build_object('name', new.full_name));
  return new;
end $$;
drop trigger if exists trg_portal_access_before on portal_access;
create trigger trg_portal_access_before before insert or update of revoked_at on portal_access
  for each row execute function portal_access_before_write();

-- Matches access rows to confirmed Supabase logins by email. After this the
-- portal goes by the login's id, so changing an email address gives no access.
create or replace function link_portal_logins(p_deal uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare v_count integer;
begin
  update portal_access a set user_id = u.id
    from auth.users u
   where a.deal_id = p_deal and a.org_id = current_org() and a.user_id is null
     and lower(u.email) = a.email and u.email_confirmed_at is not null;
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- ── Access log ─────────────────────────────────────────────────────────────
create table if not exists portal_views (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references orgs(id) on delete cascade,
  deal_id    uuid not null references deals(id) on delete cascade,
  access_id  uuid not null references portal_access(id) on delete cascade,
  viewed_at  timestamptz not null default now()
);
create index if not exists portal_views_access_idx on portal_views (access_id, viewed_at desc);

-- ── Team access: own organisation only ─────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['client_updates','portal_access','portal_views'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
    execute format('drop policy if exists org_isolation on %I', t);
    execute format('create policy org_isolation on %I for all to authenticated
                      using (org_id = current_org()) with check (org_id = current_org())', t);
    execute format('grant select on %I to authenticated', t);
  end loop;
end $$;
grant insert on client_updates to authenticated;                                    -- no update or delete
grant insert (deal_id, org_id, full_name, email) on portal_access to authenticated;
grant update (revoked_at) on portal_access to authenticated;

-- ── What a client can call ─────────────────────────────────────────────────
-- The signed-in login, but only for a session opened with an emailed code or
-- link. A password session gets null, and so sees nothing.
create or replace function portal_user() returns uuid
language sql stable set search_path = public as $$
  select case when exists (
    select 1
      from jsonb_array_elements(case when jsonb_typeof(auth.jwt() -> 'amr') = 'array'
                                     then auth.jwt() -> 'amr' else '[]'::jsonb end) a
     where a ->> 'method' in ('otp', 'magiclink')
  ) then auth.uid() end
$$;

create or replace function portal_deals()
returns table (id uuid, title text, client_name text, stage text, published_at timestamptz)
language sql stable security definer set search_path = public as $$
  select a.deal_id, u.title, u.client_name, u.stage, u.published_at
    from portal_access a
   cross join lateral (select * from client_updates c where c.deal_id = a.deal_id
                        order by c.version desc limit 1) u
   where a.user_id = portal_user() and a.revoked_at is null
   order by u.published_at desc
$$;

create or replace function portal_deal(p_deal uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_access portal_access;
  v        client_updates;
begin
  select * into v_access from portal_access
   where deal_id = p_deal and user_id = portal_user() and revoked_at is null;
  if not found then return null; end if;

  select * into v from client_updates where deal_id = p_deal order by version desc limit 1;
  if not found then return null; end if;

  -- One line per visit, not one per refresh
  if not exists (select 1 from portal_views
                  where access_id = v_access.id and viewed_at > now() - interval '15 minutes') then
    insert into portal_views (org_id, deal_id, access_id) values (v_access.org_id, p_deal, v_access.id);
  end if;

  return jsonb_build_object(
    'title', v.title, 'clientName', v.client_name, 'amount', v.amount,
    'leadName', v.lead_name, 'leadEmail', v.lead_email,
    'stage', v.stage, 'stageDates', v.stage_dates,
    'holder', v.holder, 'holderSince', v.holder_since, 'clientDue', v.client_due,
    'documents', v.documents, 'docsReceived', v.docs_received, 'docsTotal', v.docs_total,
    'updates', (select jsonb_agg(jsonb_build_object(
                         'message', c.message, 'declined', c.decline_shown,
                         'at', c.published_at, 'by', m.full_name) order by c.version desc)
                  from (select * from client_updates where deal_id = p_deal order by version desc limit 20) c
                  left join members m on m.id = c.published_by));
end $$;

revoke execute on function portal_user(), portal_deals(), portal_deal(uuid), link_portal_logins(uuid),
                           portal_funder_named(uuid, text) from public, anon, authenticated;
grant execute on function portal_deals(), portal_deal(uuid), link_portal_logins(uuid),
                          portal_funder_named(uuid, text) to authenticated;
