import Link from "next/link";
import { Card, Pill } from "@/components/ui";
import { rand } from "@/lib/format";
import { DOC_CODES, ROUTE_LABEL, VERDICT_LABEL, matchPanel, type DealFacts, type FunderRules } from "@/lib/match";

/** Funder match: which route the deal should take, and each funder's checks and missing documents. */
export function MatchCard({ funders, facts, submitted }: { funders: FunderRules[]; facts: DealFacts; submitted: Set<string> }) {
  const { matches, advice } = matchPanel(funders, facts, rand);
  const assumed = funders.filter((f) => f.route && !f.criteriaConfirmed).length;
  const tone = advice.route === "fast_track" ? "bg-ok-tint text-ok" : advice.route === "structured" ? "bg-gold-tint text-gold-ink" : "bg-sand text-slate";

  return (
    <Card className="flex flex-col gap-3">
      <div>
        <h2 className="text-base font-semibold">Funder match</h2>
        <p className="mt-1 text-sm text-muted">
          Each funder&rsquo;s checks run against the Fact Sheet, readiness and documents on file. Unknowns show as &ldquo;to confirm&rdquo;, never as a fail.
        </p>
      </div>
      <div className={`rounded-lg px-4 py-3 ${tone}`}>
        <p className="text-sm font-bold">{advice.headline}</p>
        <p className="text-sm">{advice.detail}</p>
      </div>
      {assumed ? (
        <p className="text-xs text-warn">
          {assumed} {assumed === 1 ? "funder's rules are" : "funders' rules are"} starting assumptions, not yet confirmed.{" "}
          <Link href="/funders" className="underline underline-offset-2">
            Check them
          </Link>
          .
        </p>
      ) : null}
      <ul className="flex flex-col">
        {matches.map((m) => (
          <li key={m.funder.id} className="flex flex-col gap-1.5 border-t border-sand-2 py-3">
            <span className="flex flex-wrap items-center gap-2">
              <Link href={`/funders/${m.funder.id}`} className="text-sm font-semibold hover:underline">
                {m.funder.name}
              </Link>
              <Pill tone={VERDICT_LABEL[m.verdict].tone}>{VERDICT_LABEL[m.verdict].label}</Pill>
              {m.funder.route ? <Pill>{ROUTE_LABEL[m.funder.route]}</Pill> : null}
              {submitted.has(m.funder.id) ? <Pill tone="zoho">Submitted</Pill> : null}
              {m.funder.turnaroundDays ? <span className="text-xs text-muted">~{m.funder.turnaroundDays} days to decide</span> : null}
            </span>
            {m.gates.length ? (
              <ul className="flex flex-col gap-0.5 text-xs">
                {m.gates.map((g) => (
                  <li key={g.label} className="flex gap-1.5">
                    <span aria-hidden="true" className={g.result === "pass" ? "text-ok" : g.result === "fail" ? "text-bad" : "text-warn"}>
                      {g.result === "pass" ? "✓" : g.result === "fail" ? "✗" : "?"}
                    </span>
                    <span>
                      <span className="sr-only">{g.result === "pass" ? "Passes: " : g.result === "fail" ? "Fails: " : "To confirm: "}</span>
                      <span className="font-medium">{g.label}</span> <span className="text-muted">{g.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {m.docsMissing.length || m.docsToConfirm.length ? (
              <p className="text-xs">
                {m.docsMissing.length ? (
                  <span className="text-bad">Missing: {m.docsMissing.map((d) => DOC_CODES[d]).join(", ")}. </span>
                ) : null}
                {m.docsToConfirm.length ? <span className="text-warn">To confirm: {m.docsToConfirm.map((d) => DOC_CODES[d]).join(", ")}.</span> : null}
              </p>
            ) : null}
            {m.funder.testsHardest ? <p className="text-xs text-muted">Tests hardest: {m.funder.testsHardest}</p> : null}
          </li>
        ))}
      </ul>
    </Card>
  );
}
