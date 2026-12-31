"use client";

import { useActionState } from "react";
import { giveAccess, removeAccess } from "@/app/actions/portal";
import { Field, FormMessage, Input, Submit } from "@/components/forms/fields";
import { Card, Pill } from "@/components/ui";
import { day } from "@/lib/format";
import type { PortalContact } from "@/lib/portal";

const initial = { error: null, ok: null };

export function AccessCard({ dealId, contacts }: { dealId: string; contacts: PortalContact[] }) {
  const [added, add] = useActionState(giveAccess, initial);
  const [removed, remove] = useActionState(removeAccess, initial);

  return (
    <Card className="flex flex-col gap-4">
      <div>
        <h2 className="text-base font-semibold">Who can open this deal</h2>
        <p className="mt-1 text-sm text-muted">They sign in with a code sent to their email. They see this deal only.</p>
      </div>
      {contacts.length ? (
        <ul className="flex flex-col">
          {contacts.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-sand-2 py-3 text-sm">
              <div className="min-w-0">
                <div className="font-semibold">{c.fullName}</div>
                <div className="break-all text-muted">{c.email}</div>
              </div>
              <div className="flex items-center gap-3">
                <Pill tone={!c.linked ? "warn" : c.lastSeen ? "ok" : "neutral"}>
                  {!c.linked ? "Login not created yet" : c.lastSeen ? `Last opened ${day(c.lastSeen)}` : "Not opened yet"}
                </Pill>
                <form action={remove}>
                  <input type="hidden" name="dealId" value={dealId} />
                  <input type="hidden" name="id" value={c.id} />
                  <button type="submit" aria-label={`Remove access for ${c.fullName}`} className="h-11 rounded-lg border border-line px-3 font-semibold">
                    Remove
                  </button>
                </form>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {contacts.some((c) => !c.linked) ? (
        <p className="rounded-lg bg-warn-tint px-3 py-2 text-sm text-warn">
          Create the login in Supabase under Authentication, Users, Add user, with the same email and Auto Confirm ticked. Then reload this page.
        </p>
      ) : null}
      <FormMessage {...removed} />
      <form action={add} className="flex flex-wrap items-end gap-3 border-t border-sand-2 pt-4">
        <input type="hidden" name="dealId" value={dealId} />
        <div className="flex-[1_1_180px]"><Field label="Name"><Input name="fullName" required maxLength={120} /></Field></div>
        <div className="flex-[1_1_220px]"><Field label="Email"><Input name="email" type="email" required /></Field></div>
        <Submit pendingText="Adding…">Give access</Submit>
      </form>
      <FormMessage {...added} />
    </Card>
  );
}
