# Client portal (view only)

What a client sees of their own deal: who has the next step, the eight stages with dates, the documents
still needed, and the team's messages. It is a separate app from the Deal Suite (`web/`), on its own
address, and holds no team code. Both use the same Supabase database.

The portal shows **published updates only**. The team publishes from a deal file → **Client view**.
Nothing else in the Deal Suite reaches a client, and risk flags, memos, fees and funder names can't:
a client login has no access to any table, only to the two functions in `supabase/client_portal.sql`.

Clients can't upload anything. That stays parked until the POPIA position is settled.

## Set up (one-off)

1. **Database.** Supabase → SQL Editor → paste and run `supabase/client_portal.sql` (after `checklist.sql`).
2. **Sign-in settings.** Supabase → Authentication:
   - Turn **off** "Allow new users to sign up". The team creates every login.
   - Keep "Confirm email" **on**.
   - In the **Magic link or OTP** email template, replace the link with the code: `{{ .Token }}`.
   - Add your own **SMTP** sender. Supabase's built-in email is for testing only.
3. **Vercel.** Add New → Project → import `credit_memo` a second time, with **Root Directory** `portal`.
   Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (same values as the Deal
   Suite), and optionally `PRIVACY_URL`. Give it its own address, for example `clients.<your domain>`.
4. **Deploy the Deal Suite** from the same branch, so **Client view** appears on each deal.

## Give a client access

1. Deal file → **Client view** → fill in the update → **Publish to client**.
2. Under **Who can open this deal**, add their name and email.
3. Supabase → Authentication → Users → **Add user** with that email, and tick *Auto Confirm User*.
4. Reload Client view. "Login not created yet" changes to "Not opened yet".
5. Send them the portal address. They sign in with a code sent to their email.

**Remove** takes effect straight away. Each visit is logged in `portal_views`.

## Tests

`tests/test_client_portal.py` checks the access rules against a throwaway Postgres.
