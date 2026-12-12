import { FeeActions } from "@/components/forms/commercial-forms";
import { ActivateForm, DeleteTimeButton, EndForm, RaiseLineButton, RetainerForm, TimeForm } from "@/components/forms/retainer-forms";
import { Card, Pill } from "@/components/ui";
import type { RetainerData } from "@/lib/data";
import { day, rand } from "@/lib/format";
import { ledger, monthlyFee, successCredit, suggestRetainer } from "@/lib/retainer";

/**
 * Readiness retainer for structured-route deals: a monthly bank of billable
 * hours, a time log against the readiness gaps, and the monthly fee lines.
 */
export function RetainerCard({
  dealId,
  data,
  gaps,
  quote,
  successFee,
  route,
  todayIso,
}: {
  dealId: string;
  data: RetainerData;
  gaps: { code: string; title: string }[];
  quote: { billableHours: number; weeksToReady: number } | null;
  successFee: number;
  route: "fast_track" | "structured" | null;
  todayIso: string;
}) {
  if (!data.ready) {
    return (
      <Card className="flex flex-col gap-2">
        <h2 className="text-base font-semibold">Readiness retainer</h2>
        <p className="text-sm text-muted">
          Run <span className="font-mono">supabase/matching_retainer.sql</span> in Supabase to switch on retainers and the time log.
        </p>
      </Card>
    );
  }

  const r = data.retainer;
  const open = r && r.status !== "ended" ? r : null;
  const suggestion = quote && quote.billableHours > 0 ? suggestRetainer(quote.billableHours, quote.weeksToReady) : null;
  const months = r ? ledger(r, data.entries, data.fees, todayIso) : [];
  const credit = r ? successCredit(r, data.fees, successFee) : null;
  const usedTotal = data.entries.filter((e) => e.billable).reduce((s, e) => s + e.hours, 0);
  const billed = data.fees.reduce((s, f) => s + f.amount, 0);
  const effective = usedTotal ? billed / usedTotal : null;
  const thisMonth = months[months.length - 1];

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Readiness retainer</h2>
          <p className="mt-1 text-sm text-muted">
            A monthly bank of billable hours, paid in advance, for the work that gets this client funder-ready.
          </p>
        </div>
        {r ? <Pill tone={r.status === "active" ? "ok" : r.status === "proposed" ? "gold" : "neutral"}>{r.status === "active" ? "Active" : r.status === "proposed" ? "Proposed" : "Ended"}</Pill> : null}
      </div>

      {!open ? (
        <>
          {route === "fast_track" ? (
            <p className="rounded-lg bg-ok-tint px-3 py-2 text-sm text-ok">
              A fast-track funder fits this deal, so a retainer usually isn&rsquo;t needed. Propose one only if the client needs structuring work first.
            </p>
          ) : null}
          {suggestion ? (
            <p className="rounded-lg bg-sand px-3 py-2 text-sm">
              Readiness puts ScaleForce&rsquo;s work at <strong>{quote!.billableHours} hours</strong> over about {quote!.weeksToReady} weeks. Suggested:{" "}
              <strong>
                {suggestion.hoursPerMonth} hours a month for {suggestion.months} months
              </strong>{" "}
              ({rand(monthlyFee({ hoursPerMonth: suggestion.hoursPerMonth, hourlyRate: 1450, adminPct: 0.1 }))} a month incl. admin).
            </p>
          ) : (
            <p className="text-sm text-muted">Complete the readiness assessment to get a suggested number of hours from the gap list.</p>
          )}
          <RetainerForm
            dealId={dealId}
            submitLabel="Propose retainer"
            values={{
              hoursPerMonth: suggestion?.hoursPerMonth ?? 20,
              hourlyRate: 1450,
              adminPct: 0.1,
              minTermMonths: suggestion?.months ?? 3,
              rolloverMonths: 1,
              overageCapHours: 10,
              successCreditPct: 15,
              notes: gaps.length ? `Closing the readiness gaps: ${gaps.slice(0, 6).map((g) => g.title).join("; ")}.` : null,
            }}
          />
        </>
      ) : null}

      {r ? (
        <dl className="grid grid-cols-2 gap-3 rounded-lg bg-sand p-4 text-sm sm:grid-cols-4">
          <div>
            <dt className="text-xs text-muted">Monthly fee</dt>
            <dd className="font-mono font-semibold">{rand(monthlyFee(r))}</dd>
            <dd className="text-xs text-muted">
              {r.hoursPerMonth} h × {rand(r.hourlyRate)} + {Math.round(r.adminPct * 100)}%
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Term</dt>
            <dd className="font-semibold">{r.minTermMonths} months minimum</dd>
            <dd className="text-xs text-muted">{r.startOn ? `From ${day(r.startOn)}` : "Not signed yet"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Rollover and overage</dt>
            <dd className="font-semibold">{r.rolloverMonths ? `${r.rolloverMonths} month rollover` : "No rollover"}</dd>
            <dd className="text-xs text-muted">Overage cap {r.overageCapHours ?? "none"} h a month</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Success-fee credit</dt>
            <dd className="font-mono font-semibold">{credit ? rand(credit.credit) : "–"}</dd>
            <dd className="text-xs text-muted">
              {successFee ? `Paid ${rand(credit?.paid ?? 0)}; capped at ${r.successCreditPct}% (${rand(credit?.cap ?? 0)})` : `Capped at ${r.successCreditPct}% of the success fee`}
            </dd>
          </div>
        </dl>
      ) : null}

      {r?.status === "proposed" ? (
        <div className="flex flex-col gap-3">
          <ActivateForm dealId={dealId} id={r.id} />
          <details>
            <summary className="cursor-pointer text-sm font-semibold">Edit the proposal</summary>
            <div className="mt-3">
              <RetainerForm
                dealId={dealId}
                submitLabel="Save changes"
                values={{ ...r }}
              />
            </div>
          </details>
        </div>
      ) : null}

      {months.length ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-semibold">Hour bank</h3>
          {thisMonth ? (
            <p className="text-sm">
              {thisMonth.label}: <strong>{thisMonth.used} h used</strong> of {thisMonth.allowance + thisMonth.carriedIn} h available
              {thisMonth.carriedIn ? ` (${thisMonth.carriedIn} h carried in)` : ""}.
              {thisMonth.overage ? <span className="text-bad"> {thisMonth.overage} h over the bank.</span> : null}
              {effective ? <span className="text-muted"> Effective rate so far {rand(effective)} an hour.</span> : null}
            </p>
          ) : null}
          <div className="scroll-x">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="py-1.5 pr-2 font-semibold">Month</th>
                  <th className="py-1.5 pr-2 text-right font-semibold">Bank</th>
                  <th className="py-1.5 pr-2 text-right font-semibold">Carried in</th>
                  <th className="py-1.5 pr-2 text-right font-semibold">Used</th>
                  <th className="py-1.5 pr-2 text-right font-semibold">Lapses</th>
                  <th className="py-1.5 pr-2 text-right font-semibold">Overage</th>
                  <th className="py-1.5 text-right font-semibold">Billing</th>
                </tr>
              </thead>
              <tbody>
                {months.map((m) => (
                  <tr key={m.key} className="border-t border-sand-2 align-top">
                    <td className="py-2 pr-2 font-medium">{m.label}</td>
                    <td className="py-2 pr-2 text-right font-mono">{m.allowance}</td>
                    <td className="py-2 pr-2 text-right font-mono">{m.carriedIn || "–"}</td>
                    <td className="py-2 pr-2 text-right font-mono">{m.used}</td>
                    <td className={`py-2 pr-2 text-right font-mono ${m.expired ? "text-warn" : ""}`}>{m.expired || "–"}</td>
                    <td className={`py-2 pr-2 text-right font-mono ${m.overage ? "font-bold text-bad" : ""}`}>
                      {m.overage || "–"}
                      {m.overageOverCap ? <div className="text-[11px] font-normal">{m.overageOverCap} h over cap: needs approval</div> : null}
                    </td>
                    <td className="py-2 text-right">
                      <div className="flex flex-col items-end gap-1.5">
                        {m.retainerLine ? (
                          <span className="text-xs text-muted">Retainer {rand(m.retainerLine.amount)} added</span>
                        ) : open ? (
                          <RaiseLineButton dealId={dealId} retainerId={r!.id} month={m.key} kind="retainer" label={`Bill ${rand(m.retainerFee)}`} />
                        ) : null}
                        {m.overageBillable > 0 ? (
                          m.overageLine ? (
                            <span className="text-xs text-muted">Overage {rand(m.overageLine.amount)} added</span>
                          ) : (
                            <RaiseLineButton dealId={dealId} retainerId={r!.id} month={m.key} kind="overage" label={`Bill overage ${rand(m.overageFee)}`} />
                          )
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {data.fees.length ? (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">Retainer invoices</h3>
          <ul className="flex flex-col">
            {data.fees.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-sand-2 py-2 text-sm">
                <span className="flex flex-col">
                  <span>{f.description}</span>
                  <span className="text-xs text-muted">
                    {f.paidOn ? `Paid ${day(f.paidOn)}` : f.invoicedOn ? `Invoiced ${day(f.invoicedOn)}${f.invoiceRef ? ` · ${f.invoiceRef}` : ""}` : "Not invoiced yet"}
                  </span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="font-mono">{rand(f.amount)}</span>
                  <FeeActions dealId={dealId} feeId={f.id} invoiced={Boolean(f.invoicedOn)} paid={Boolean(f.paidOn)} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {r && r.status !== "proposed" ? (
        <div className="flex flex-col gap-3 border-t border-sand-2 pt-4">
          <h3 className="text-sm font-semibold">Log time</h3>
          <TimeForm dealId={dealId} retainerId={open ? r.id : null} gaps={gaps} />
        </div>
      ) : null}

      {data.entries.length ? (
        <details>
          <summary className="cursor-pointer text-sm font-semibold">
            Time log ({data.entries.length} {data.entries.length === 1 ? "entry" : "entries"}, {Math.round(usedTotal * 10) / 10} h billable)
          </summary>
          <ul className="mt-2 flex flex-col">
            {data.entries.map((e) => (
              <li key={e.id} className="flex flex-wrap items-start justify-between gap-2 border-t border-sand-2 py-2 text-sm">
                <span className="flex min-w-0 flex-col">
                  <span>
                    <span className="font-mono">{e.hours} h</span> · {e.description}
                    {!e.billable ? <span className="ml-1 text-xs text-muted">(not billable)</span> : null}
                  </span>
                  <span className="text-xs text-muted">
                    {day(e.workedOn)}
                    {e.member ? ` · ${e.member}` : ""}
                    {e.gapCode ? ` · ${gaps.find((g) => g.code === e.gapCode)?.title ?? e.gapCode}` : ""}
                  </span>
                </span>
                <DeleteTimeButton dealId={dealId} id={e.id} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {open?.status === "active" ? (
        <details>
          <summary className="cursor-pointer text-sm font-semibold">End the retainer</summary>
          <div className="mt-3">
            <EndForm dealId={dealId} id={open.id} />
          </div>
        </details>
      ) : null}
    </Card>
  );
}
