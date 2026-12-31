"""
Client portal access rules, against a throwaway Postgres (see test_db.py).

    TEST_DATABASE_URL=postgresql://postgres@localhost:5432/postgres pytest tests/test_client_portal.py

Wipes the database. NEVER point TEST_DATABASE_URL at the real Supabase project.
"""
import json
import os
from contextlib import contextmanager
from pathlib import Path

import pytest

URL = os.environ.get("TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not URL, reason="TEST_DATABASE_URL not set")
ROOT = Path(__file__).resolve().parents[1]
FILES = ["tests/supabase_stub", "supabase/schema", "supabase/bootstrap", "supabase/web_app_v2", "supabase/phase1",
         "supabase/phase4", "supabase/phase3", "supabase/phase5", "supabase/transaction_summary", "supabase/dashboard",
         "supabase/matching_retainer", "supabase/checklist", "supabase/client_portal", "supabase/client_portal"]
JAQUES, CLIENT, OTHER = (f"00000000-0000-0000-0000-00000000000{n}" for n in (1, 2, 3))


@pytest.fixture(scope="module")
def pg():
    import psycopg
    assert "supabase.co" not in URL and "pooler.supabase.com" not in URL, "refusing to wipe a Supabase DB"
    with psycopg.connect(URL, autocommit=True) as c:
        c.execute("drop schema if exists public cascade; create schema public;"
                  "drop schema if exists auth cascade; drop schema if exists storage cascade;")
        for r in ("authenticated", "anon"):
            c.execute(f"do $$ begin if not exists (select from pg_roles where rolname='{r}') "
                      f"then create role {r}; end if; end $$;")
        # Supabase grants everything on new tables and functions by default; the SQL has to cope with that
        c.execute("alter default privileges in schema public grant all on tables to anon, authenticated;"
                  "alter default privileges in schema public grant execute on functions to anon, authenticated;")
        for f in FILES:  # client_portal twice: it must be safe to re-run
            c.execute((ROOT / f"{f}.sql").read_text())
        c.execute("grant usage on schema public, auth to anon, authenticated")
        c.execute("insert into auth.users values (%s,'jaques@x.co.za',now()),(%s,'client@a.co.za',now()),"
                  "(%s,'other@b.co.za',now())", (JAQUES, CLIENT, OTHER))
        c.execute("update members set user_id=%s where full_name='Jaques Davidson'", (JAQUES,))
        yield c
        c.execute("alter default privileges in schema public revoke all on tables from anon, authenticated;"
                  "alter default privileges in schema public revoke execute on functions from anon, authenticated;")


@contextmanager
def signed_in(pg, user, aal="aal1", method="otp", role="authenticated"):
    """Runs statements as a Supabase session would."""
    with pg.transaction():
        pg.execute("select set_config('request.jwt.claim.sub', %s, true), set_config('request.jwt.claims', %s, true)",
                   (user or "", json.dumps({"sub": user, "aal": aal, "amr": [{"method": method}]})))
        pg.execute(f"set local role {role}")
        yield pg


def team(pg):
    return signed_in(pg, JAQUES, aal="aal2", method="totp")


def one(cur):
    return cur.fetchone()[0]


@pytest.fixture(scope="module")
def deals(pg):
    """Deal A shared with CLIENT, deal B shared with OTHER, deal C shared with CLIENT but never published."""
    org = one(pg.execute("select id from orgs"))
    ids = []
    with team(pg):
        for n in "ABC":
            cid = one(pg.execute("insert into clients (org_id, legal_name) values (%s,%s) returning id", (org, f"{n} (Pty) Ltd")))
            ids.append(one(pg.execute("insert into deals (org_id, client_id, deal_name, funding_required, notes)"
                                      " values (%s,%s,%s,5000000,'SECRET NOTE') returning id", (org, cid, f"Deal {n}"))))
        for d, e in ((ids[0], "Client@A.co.za "), (ids[1], "other@b.co.za"), (ids[2], "client@a.co.za")):
            pg.execute("insert into portal_access (org_id, deal_id, full_name, email) values (%s,%s,'P',%s)", (org, d, e.strip()))
            assert one(pg.execute("select link_portal_logins(%s)", (d,))) == 1
        for d in ids[:2]:
            publish(pg, org, d)
    return org, ids


def publish(pg, org, deal, message="We have started.", **extra):
    cols = {"org_id": org, "deal_id": deal, "version": 0, "title": "Purchase", "client_name": "x", "amount": 0,
            "stage": "diligence", "holder": "client", "holder_since": "2026-12-24", "message": message, **extra}
    pg.execute(f"insert into client_updates ({','.join(cols)}) values ({','.join(['%s'] * len(cols))})", list(cols.values()))


def test_client_sees_only_their_published_deal(pg, deals):
    org, (a, b, c) = deals
    with signed_in(pg, CLIENT):
        assert [r[0] for r in pg.execute("select id from portal_deals()").fetchall()] == [a]
        got = one(pg.execute("select portal_deal(%s)", (a,)))
        assert got["clientName"] == "A (Pty) Ltd" and got["amount"] == 5000000
        assert "SECRET" not in json.dumps(got)
        assert one(pg.execute("select portal_deal(%s)", (b,))) is None
        assert one(pg.execute("select portal_deal(%s)", (c,))) is None


def test_client_reads_no_table_at_all(pg, deals):
    import psycopg
    tables = [r[0] for r in pg.execute(
        "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace "
        "where n.nspname='public' and c.relkind in ('r','v')").fetchall()]
    assert len(tables) > 20
    for role, user in (("authenticated", CLIENT), ("anon", None)):
        for t in tables:
            try:
                with signed_in(pg, user, role=role):
                    n = one(pg.execute(f'select count(*) from "{t}"'))
            except psycopg.errors.InsufficientPrivilege:
                n = 0
            assert n == 0, f"{role} can read {t}"


def test_client_cannot_write(pg, deals):
    import psycopg
    org, (a, b, _) = deals
    for sql in (f"insert into portal_access (org_id, deal_id, full_name, email) values ('{org}','{b}','x','client@a.co.za')",
                "update portal_access set revoked_at = null",
                "delete from portal_access"):
        try:
            with signed_in(pg, CLIENT):
                assert pg.execute(sql).rowcount == 0
        except psycopg.Error:
            pass
    with pytest.raises(psycopg.Error):
        with signed_in(pg, CLIENT):
            publish(pg, org, a)
    with signed_in(pg, CLIENT):
        assert one(pg.execute("select link_portal_logins(%s)", (b,))) == 0


def test_password_session_and_anonymous_see_nothing(pg, deals):
    import psycopg
    _, (a, *_) = deals
    with signed_in(pg, CLIENT, method="password"):
        assert pg.execute("select * from portal_deals()").fetchall() == []
        assert one(pg.execute("select portal_deal(%s)", (a,))) is None
    with pytest.raises(psycopg.errors.InsufficientPrivilege):
        with signed_in(pg, None, role="anon"):
            pg.execute("select portal_deal(%s)", (a,))


def test_nothing_reaches_the_client_until_published(pg, deals):
    org, (a, *_) = deals
    with team(pg):
        pg.execute("update deals set stage='Due Diligence', funding_required=9000000 where id=%s", (a,))
    with signed_in(pg, CLIENT):
        assert one(pg.execute("select portal_deal(%s)", (a,)))["amount"] == 5000000
    with team(pg):
        publish(pg, org, a, "Second update.", decline_shown=True)
        assert one(pg.execute("select max(version) from client_updates where deal_id=%s", (a,))) == 2
    with signed_in(pg, CLIENT):
        got = one(pg.execute("select portal_deal(%s)", (a,)))
        assert got["amount"] == 9000000
        assert [u["message"] for u in got["updates"]] == ["Second update.", "We have started."]
        assert got["updates"][0]["declined"] and got["updates"][0]["by"] == "Jaques Davidson"


def test_published_updates_cannot_be_changed(pg, deals):
    import psycopg
    for sql in ("update client_updates set message='x'", "delete from client_updates"):
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            with team(pg):
                pg.execute(sql)


@pytest.mark.parametrize("message", ["Investec has it.", "Sent to BPL today", "business partners replied", "PEGASUS said no"])
def test_funder_names_are_blocked(pg, deals, message):
    import psycopg
    org, (a, *_) = deals
    with team(pg):
        pg.execute("insert into submissions (org_id, deal_id, funder_id, status) select %s,%s,id,'Declined' from funders "
                   "where name='Pegasus Capital' and not exists (select 1 from submissions where deal_id=%s)", (org, a, a))
    with pytest.raises(psycopg.errors.CheckViolation):
        with team(pg):
            publish(pg, org, a, message)


def test_ordinary_business_words_are_allowed(pg, deals):
    org, (_, b, _) = deals
    with team(pg):
        publish(pg, org, b, "Your business partner and merchant accounts look good. We raised capital questions.")


def test_visits_are_logged_once_and_access_can_be_removed(pg, deals):
    _, (a, *_) = deals
    assert one(pg.execute("select count(*) from portal_views where deal_id=%s", (a,))) == 1
    with team(pg):
        pg.execute("update portal_access set revoked_at=now() where deal_id=%s", (a,))
    with signed_in(pg, CLIENT):
        assert pg.execute("select * from portal_deals()").fetchall() == []
        assert one(pg.execute("select portal_deal(%s)", (a,))) is None
    actions = {r[0] for r in pg.execute("select action from activity_log where deal_id=%s", (a,)).fetchall()}
    assert {"client_update.published", "portal_access.given", "portal_access.removed"} <= actions


def test_viewer_cannot_publish(pg, deals):
    import psycopg
    org, (a, *_) = deals
    pg.execute("update members set role='viewer' where user_id=%s", (JAQUES,))
    try:
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            with team(pg):
                publish(pg, org, a)
    finally:
        pg.execute("update members set role='admin' where user_id=%s", (JAQUES,))
