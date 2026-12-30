# Deal Suite web app

The Next.js front end for the ScaleForce Capital Deal Suite (Phase 0 and the start of Phase 2 in
the implementation plan). It reads the same Supabase database as the Streamlit app, so every deal
created there shows up here.

What's in it:

- **Login with two-factor.** Email and password, then a 6-digit code from an authenticator app.
  First sign-in walks each person through scanning a QR code. Nothing else opens until the code is
  entered, and the database itself hides all deal data from a session without two-factor.
- **Deal forms:** create a deal (and its client), move a deal between stages or close it with an
  outcome, edit its details, and add notes. Every change is logged against the deal ID and
  attributed to the person who made it.
- **Pipeline** — live deals, pipeline value, high-risk flags and funded totals, plus the six-stage
  board, all read from the `v_pipeline` view.
- **Deal file** — deal header, stage stepper, latest assessment and the audit trail
  (stage history plus activity log) for one deal ID.

Access is enforced by the database, not the app: the org-isolation RLS policies in
`supabase/schema.sql` only return rows for the signed-in user's organisation.

## Deploy on Vercel

1. **Add New → Project** → import `credit_memo`.
2. **Root Directory:** `web`
3. **Application Preset:** Next.js (Vercel detects it once the root is `web`)
4. **Environment Variables:**
   - `NEXT_PUBLIC_SUPABASE_URL`: Supabase → Project Settings → API
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: the **publishable** (anon) key, never the secret key
5. **Deploy.**

The Hobby plan is for non-commercial use, so move the project to Pro before real client data goes
in.

## Give the team logins

1. Supabase → **Authentication → Users → Add user → Create new user**, one per person
   (tick *Auto Confirm User*).
2. Supabase → **Authentication → URL Configuration**: set **Site URL** to the Vercel URL.
3. SQL Editor → run `supabase/link_auth_users.sql` after putting each person's email on their
   `members` row. That links each login to its team member, which is what RLS keys on.

Someone who signs in before being linked sees a "not linked yet" message rather than an error.

## Switch on two-factor and the deal forms (one-off)

1. Supabase → **Authentication → Multi-Factor**: make sure **TOTP** is enabled.
2. Deploy this version, sign in and set up your authenticator.
3. Supabase → SQL Editor → paste and run **`supabase/web_app_v2.sql`**. It makes the database
   require two-factor for every read, attributes web-app edits to the signed-in person, and gives
   the web app permission to write deals, clients and notes. The Streamlit app is unaffected: it
   connects with the database connection string, not as a signed-in user.

Lost phone? An admin deletes the person's factor in Supabase → Authentication → Users → the user →
MFA factors. They set up a new one at their next sign-in.

## Phase 1: funders, submissions, mandates and fees (one-off)

Run **`supabase/phase1.sql`** in the SQL Editor (after `web_app_v2.sql`). It adds:

- **Funders** (`/funders`): the panel (Business Partners Limited, Investec, Pegasus Capital, Tuhf,
  Merchant Capital, GenFin, Lulalend) with appetite fields to fill in. Add a funder from the
  Funders page, or on the fly from any funder dropdown ("New funder…").
- **Submissions** on each deal: one row per funder, with status, terms and decision. Accepting
  an approved offer places the deal with that funder.
- **Mandate and fees** on each deal: pick the engagement letter structure (the same six as the
  Engagement Letter Generator, plus the three diagnostic tiers from `pricing.yaml`). The fee lines
  are created from its milestones, a commitment fee is set off against the first milestone, and
  each line is marked invoiced and paid. New mandates default to the Engagement Letter
  Generator's terms: no minimum success fee, 6 months' exclusivity, 12-month fee-protection tail.
- **Revenue watch** on the pipeline: approved but not invoiced, invoices past the 7-day term,
  exclusivity ending within 30 days, and closed deals still inside the fee-protection tail.
- **Automatic audit**: every change to funders, submissions, mandates, fees, clients and documents
  is logged by the database, whichever app made it.

Fee structures live in the `fee_structures` table; edit rates or milestones there (Supabase →
Table Editor). Existing mandates keep the terms they were signed on.

## Phase 4: funding readiness and funder match (one-off)

Run **`supabase/phase4.sql`** in the SQL Editor (after `phase1.sql`). It adds:

- **Funding readiness** on each deal: the 35-criterion rubric from the Brokerage transformation
  project (7 dimensions, weighted to 100). Answer Yes / No / N/A per criterion; the score, verdict
  band, gap register, Stage 1 remediation quote and weeks-to-ready follow the diagnostic engine's
  rules. The score also shows on the pipeline cards. The rubric, gap library and Stage 1 pricing
  are one JSON document in `readiness_config`, so recalibrating needs no code change.
- **Funder match** on each deal: every funder on the panel ranked strong / possible / weak against
  the deal's product, amount and readiness score, with the reasons. Funders with no appetite on file
  show as "appetite unknown" until their page is filled in.
- **Fee defaults** moved to the Engagement Letter Generator's terms for new mandates (existing
  mandates keep what they were signed on).

## Phase 3: credit memos with Claude (one-off)

1. Run **`supabase/phase3.sql`** in the SQL Editor (after `phase4.sql`).
2. In Vercel → Settings → Environment Variables, add **`ANTHROPIC_API_KEY`** as a **Secret**
   (unlike the Supabase variables, this one must stay secret: it is only read on the server).
   Optional: `MEMO_MODEL` to use a different Claude model (default `claude-opus-5-5`).
3. Redeploy.

Each deal file then has a **Credit memo** button. The memo page:

- drafts the memo with Claude from everything stored on the deal (Fact Sheet, financial periods,
  risk engine flags, funding readiness and gaps, funder submissions, mandate, documents) and
  streams it onto the page as it's written; every section names the records it was built from;
- saves each draft as a version (`assessment_runs`, `run_type = credit_memo`), the same table the
  Streamlit Credit Memo page uses, so memos from either app show up together;
- lets an analyst or admin **approve** a version. Approval is final, recorded in the audit trail,
  and a saved memo's text can't be edited afterwards;
- prints to PDF on a clean A4 letterhead (Download PDF), or downloads the Markdown.

Capturing the Fact Sheet and financials still happens in the Streamlit app for now.

## Fact Sheet in the web app, stage 1 (one-off)

Run **`supabase/phase5.sql`** in the SQL Editor (after `phase3.sql`). No new Vercel settings: it
uses the same `ANTHROPIC_API_KEY`.

Each deal file then has a **Fact Sheet** button. The page has the same nine sections, fields, risk
rules and assessment prompt as the Streamlit Fact Sheet, and saves the same records:

- **Drafts:** the form saves itself 15 seconds after you stop typing (or press Save draft). One
  working draft per deal; anyone in the team can pick it up.
- **Upload and read:** in sections 05 and 06, upload the AFS / management accounts or bank
  statement PDFs. They go straight from the browser into the private `deal-documents` bucket
  (so Vercel's upload limit doesn't apply; 20 MB per batch), are listed on the deal, and Claude
  reads them (text or scanned) to fill in the figures for you to check.
- **Risk engine:** the flags update as you type.
- **Generate assessment:** Claude writes the Deal Fact Sheet Assessment onto the page. Then, in one
  transaction, the draft becomes the submitted Fact Sheet version, and its financial periods,
  assessment run and risk flags are saved, exactly as Streamlit does. A submitted version can't be
  changed; editing afterwards starts a new draft version.
- Fact Sheets saved by the Streamlit page open in the web form too.

Not in this stage: the client link (clients filling in their own Fact Sheet). It stays parked
until the POPIA position on client uploads is settled; the Streamlit client link is unchanged.

## Transaction Summaries (one-off)

Run **`supabase/transaction_summary.sql`** in the SQL Editor (after `phase5.sql`). It adds the
summaries table, marks Jaques Davidson, Zach Moses and Shaun Hartley as approvers, and sets prime
at 10.75%. Uses the same `ANTHROPIC_API_KEY`.

Each deal file then has a **Transaction Summary** button. It builds the short, branded snapshot
that goes to lenders and investors, on the ScaleForce letterhead:

1. **Brief:** choose lender submission or investor briefing, the recipient and the action; describe
   the deal in your own words. **Draft with Claude** writes the wording, the parties and the links
   for the schematics from the brief plus everything stored on the deal.
2. **Figures:** facility, security, term, margin, use of funds, sources, affordability, and up to
   two companies' financial snapshots (from the Fact Sheet, typed in, or read from uploaded AFS or
   management accounts by Claude). LTV, instalments at the prime setting, DSCR, totals,
   percentages, margins, growth and gearing are **calculated by the app, never by Claude**.
   Wording refers to them with tokens like `{LTV}` and `{DSCR}`, so text and tables always agree.
3. **Parties:** the transaction and stakeholder schematics are drawn from the parties and links,
   in a fixed 3 × 3 layout (lender top, borrower centre, adviser top right).
4. **Wording:** every sentence is editable; sections can be switched on or off.
5. **Preview / Download PDF:** A4 pages, page numbers, letterhead and footer. Print from Chrome or
   Edge with "Save as PDF". The preview warns if a page runs over one sheet.

Versions: one working draft per deal (saves itself). Jaques, Zach or Shaun approves it, which
locks it. **Mark as sent** records the date and, if a panel funder is chosen, a funder submission on
the deal. **New version from this one** starts a fresh draft, e.g. for another lender. Approvers
(or admins) change the prime rate in the side panel after each MPC meeting.

## Dashboard (one-off)

Run **`supabase/dashboard.sql`** in the SQL Editor (after `transaction_summary.sql`). It adds a
closed date to deals (stamped automatically when a deal is funded, declined or withdrawn, and
backfilled for deals already closed) and the stage odds used for expected fees: Lead 10%,
Intake 20%, Due Diligence 40%, Credit Committee 60%, Lender Placement 80%.

**Dashboard** sits next to Pipeline in the top bar. It's the Streamlit Deal Lifecycle Dashboard,
reading live from the Deal Suite instead of an uploaded workbook, with revenue added:

- Filters: period (year to date, quarter, 12 months, all time), deal lead, product
- Headline figures: live pipeline, expected fees (open fee lines × stage odds), capital raised and
  win rate, fees invoiced / paid / unpaid, screening SLA breaches (a deal still in Lead more than 7
  days after it was opened), exceptions
- Pipeline by stage (tap a stage to list its deals), fees by month, capital raised by month
- Exceptions, ranked: SLA breaches, idle deals (no stage move in 30 days), deals in Due Diligence or
  later with no mandate, and the revenue leakage alerts (not invoiced, overdue, exclusivity ending,
  in tail)
- Deal register with status filters, funder results, and a team view by deal lead
- **Download report**: the same figures on the ScaleForce letterhead, A4 landscape with page
  numbers (print to PDF from Chrome or Edge). **Deal register (CSV)** for Excel.

## Funder matching and readiness retainers (one-off)

Run **`supabase/matching_retainer.sql`** in the SQL Editor (after `dashboard.sql`).

**Matching.** Each funder is on the **fast track** (decides mainly on bank statements, e.g.
Merchant Capital up to R5m: submit quickly, success fee only) or the **structured** route (banks
and institutions that need financials, security and structuring: billable readiness work). On
the deal file, **Funder match** runs every funder's checks (product, ticket, months trading,
monthly turnover, returned debits, months of statements, security, readiness score) against the
Fact Sheet, readiness answers and documents on file, lists the documents each funder still needs,
and recommends a route. Unknowns show as "to confirm", never as a fail.

The SQL seeds the panel with **starting assumptions** (route, ticket sizes, documents), marked
"Rules assumed" on the Funders page until someone ticks "confirmed" on the funder. Edit them on
each funder's page under *Matching rules*.

**Retainer.** For structured deals, the **Readiness retainer** card suggests hours from the
readiness gap list (ScaleForce hours spread over the time to readiness, at least 3 months), and
proposes a monthly bank of billable hours at R1,450 an hour plus 10% admin, paid in advance:

- unused hours roll over for one month, then lapse
- time beyond the bank is overage, billed monthly up to a cap; above the cap needs approval
- retainer fees paid are credited against the success fee, capped at 15% of the success fee
- log time per gap; the hour bank, effective hourly rate and each month's billing show on the card
- **Bill** adds the month's retainer or overage to the deal's invoices (each month only once);
  mark them invoiced and paid as usual. The dashboard flags months and overage not yet billed.

The retainer terms are commercial suggestions: have the engagement-letter wording checked.

## Documents checklist and verification pack (one-off)

Run **`supabase/checklist.sql`** in the SQL Editor (after `matching_retainer.sql`).

**Documents checklist** on the deal file: the standard list for banks and investment funding
companies, plus extra items by deal type.

- **Standard:** financial statements (three years, one line each), management accounts (if the
  latest statements are over six months old), debtors' and creditors' age analysis (three months),
  business bank statements (six months, ticked month by month), business profile, material
  contracts, sureties' personal balance sheets (one per surety), asset or property valuations.
- **Property finance:** title deed, offer to purchase or sale agreement, leases and rental schedule.
- **Acquisition or buy-out:** sale agreement or heads of terms, target financials, business
  valuation, funding structure.
- **Term finance:** cash flow projections.

It starts automatically when a deal moves into **Due Diligence**, or with **Start checklist**.
Each item is outstanding, requested, received, checked (records who) or not applicable (needs a
reason); files upload straight onto the item. **Copy outstanding list** gives an email-ready
list for the client.

**Lender Placement gate:** moving a deal to Lender Placement asks which lender it's being placed
with. Fast-track lenders need only what they decide on (bank statements); banks and other
structured lenders need the full checklist. Until everything is in (or marked not applicable)
the move is blocked; Jaques, Zach or Shaun can override with a reason, which is logged.

**Verification pack** (`/deals/<id>/pack`): a cover page on the letterhead listing every document,
its status, dates, checker and notes (print to PDF), a zip of all the files numbered in checklist
order with an index (built in the browser), and **Mark pack as sent**, which records a
submission to the lender. Funder matching now reads the checklist for documents on file, and the
dashboard flags documents requested more than 14 days ago and shows "% in" per deal.

## Client view (one-off)

Run **`supabase/client_portal.sql`** in the SQL Editor (after `checklist.sql`). Each deal file then has a
**Client view** button: choose what the client sees, write a message, check the preview, and publish. The
client reads it in a separate app; see `portal/README.md` for its setup and for giving clients access.

- Nothing goes out automatically, and a published update can't be edited, only followed by a new one.
- An update that names a funder is blocked. A decline stays held back until someone ticks that they have
  phoned the client.
- Publishing and access changes are recorded in the deal's audit trail.

## Run locally

```bash
cd web
cp .env.example .env.local   # fill in the two values
npm install
npm run dev                  # http://localhost:3000
```

## Notes for whoever works on this next

- Next.js 16: route protection lives in `src/proxy.ts` (the old `middleware.ts` was renamed), and
  Cache Components is on, so anything that reads the session sits inside `<Suspense>`.
- Fonts are bundled through `@fontsource`, so builds never call Google Fonts.
- Colours come from the demo's house style; see the tokens in `src/app/globals.css`.
