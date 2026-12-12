import Link from "next/link";
import { AddSuretyForm, ChecklistRow, ChecklistTools, StartChecklistForm } from "@/components/forms/checklist-forms";
import { Card, Pill } from "@/components/ui";
import { GROUP_LABEL, GROUPS, groupsFor, isIn, outstandingText, placementCheck, type LenderRules } from "@/lib/checklist";
import type { ChecklistData } from "@/lib/data";

/**
 * Documents checklist on the deal file: the standard list for banks and
 * investment funding companies, plus items for the deal type. Starts when the
 * deal moves into Due Diligence, or from the button here.
 */
export function ChecklistCard({
  dealId,
  orgId,
  client,
  product,
  data,
  lender,
  todayIso,
  canEdit,
}: {
  dealId: string;
  orgId: string;
  client: string;
  product: string | null;
  data: ChecklistData;
  lender: LenderRules | null;
  todayIso: string;
  canEdit: boolean;
}) {
  if (!data.ready) {
    return (
      <Card className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Documents checklist</h2>
        <p className="text-sm text-muted">
          Run <span className="font-mono">supabase/checklist.sql</span> in Supabase to switch on the documents checklist and verification pack.
        </p>
      </Card>
    );
  }

  const items = data.items;
  const present = [...new Set(items.map((i) => i.group))];
  const required = items.filter((i) => i.required);
  const inCount = required.filter(isIn).length;
  const full = placementCheck(items, lender?.route === "fast_track" ? null : lender);
  const fast = placementCheck(items, { name: "Fast-track lenders", route: "fast_track", docCodes: ["bank_statements"] });
  const pct = required.length ? Math.round((inCount / required.length) * 100) : 0;

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Documents checklist</h2>
          <p className="mt-1 text-sm text-muted">
            What banks and investment funding companies need before the deal goes to Lender Placement.
          </p>
        </div>
        {items.length ? (
          <Link href={`/deals/${dealId}/pack`} className="flex h-10 items-center rounded-lg bg-navy px-4 text-sm font-semibold text-white">
            Verification pack →
          </Link>
        ) : null}
      </div>

      {!items.length ? (
        <>
          <p className="rounded-lg bg-sand px-3 py-2 text-sm">
            Starts automatically when the deal moves into Due Diligence. Start it now if you&rsquo;ve gauged appetite and are proceeding.
          </p>
          {canEdit ? <StartChecklistForm dealId={dealId} suggested={groupsFor(product)} /> : null}
        </>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-3">
              <div className="h-2.5 flex-1 rounded-full bg-sand-2" aria-hidden="true">
                <div className="h-2.5 rounded-full bg-ok" style={{ width: `${pct}%` }} />
              </div>
              <span className="text-sm font-semibold">
                {inCount} of {required.length} in
              </span>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              <Pill tone={full.ready ? "ok" : "warn"}>
                {lender && lender.route !== "fast_track" ? lender.name : "Banks and structured lenders"}: {full.ready ? "ready to place" : `${full.outstanding.length} outstanding`}
              </Pill>
              <Pill tone={fast.ready ? "ok" : "neutral"}>Fast track (bank statements): {fast.ready ? "ready" : "not yet"}</Pill>
            </div>
          </div>

          {canEdit ? <ChecklistTools dealId={dealId} outstanding={required.length - inCount} outstandingText={outstandingText(items, client, todayIso)} /> : null}

          {GROUPS.filter((g) => present.includes(g)).map((g) => (
            <section key={g} aria-label={GROUP_LABEL[g]} className="flex flex-col">
              <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-gold-ink">{GROUP_LABEL[g]}</h3>
              <ul className="flex flex-col">
                {items
                  .filter((i) => i.group === g)
                  .map((i) => (
                    <ChecklistRow
                      key={i.id}
                      item={i}
                      dealId={dealId}
                      orgId={orgId}
                      documents={data.documents}
                      checkerName={i.checkedBy ? data.checkers[i.checkedBy] ?? null : null}
                      todayIso={todayIso}
                      canEdit={canEdit}
                    />
                  ))}
              </ul>
              {g === "standard" && canEdit ? (
                <div className="border-t border-sand-2 pt-3">
                  <AddSuretyForm dealId={dealId} />
                </div>
              ) : null}
            </section>
          ))}

          {canEdit && present.length < GROUPS.length ? (
            <details>
              <summary className="cursor-pointer text-sm font-semibold">Add documents for another deal type</summary>
              <div className="mt-3">
                <StartChecklistForm dealId={dealId} suggested={[]} present={present} />
              </div>
            </details>
          ) : null}
        </>
      )}
    </Card>
  );
}
