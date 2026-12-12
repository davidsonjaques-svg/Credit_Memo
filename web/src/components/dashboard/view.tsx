"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { Pill, outcomeTone } from "@/components/ui";
import type { DashboardSource } from "@/lib/data";
import {
  IDLE_DAYS,
  PERIOD_LABEL,
  SCREENING_SLA_DAYS,
  buildDashboard,
  rFull,
  rShort,
  registerCsv,
  type Dashboard,
  type Period,
} from "@/lib/dashboard";

const STATUS = ["Live", "Funded", "Declined", "Withdrawn", "All"] as const;
type Status = (typeof STATUS)[number];

const pct = (v: number | null) => (v === null ? "–" : `${Math.round(v * 100)}%`);
const days = (v: number | null) => (v === null ? "–" : `${Math.round(v)}`);
const longDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

function Section({ title, hint, children, action }: { title: string; hint?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-white p-5">
      <header className="flex flex-wrap items-end justify-between gap-2 border-b-2 border-gold pb-2">
        <div>
          <h2 className="text-base font-bold text-navy">{title}</h2>
          {hint ? <p className="text-xs text-muted">{hint}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub: string; tone?: "bad" | "warn" | "ok" }) {
  const subColor = tone === "bad" ? "text-bad" : tone === "warn" ? "text-warn" : tone === "ok" ? "text-ok" : "text-muted";
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-line border-t-[3px] border-t-gold bg-white px-4 py-3.5">
      <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{label}</span>
      <span className="font-mono text-[24px] font-bold leading-tight text-navy">{value}</span>
      <span className={`text-xs ${subColor}`}>{sub}</span>
    </div>
  );
}

export function DashboardView({ source, todayIso }: { source: DashboardSource; todayIso: string }) {
  const [period, setPeriod] = useState<Period>("ytd");
  const [owner, setOwner] = useState("all");
  const [product, setProduct] = useState("all");
  const [status, setStatus] = useState<Status>("Live");
  const [stage, setStage] = useState<string | null>(null);
  // Same "today" on the server and in the browser (South African date), so nothing shifts on load
  const today = useMemo(() => new Date(`${todayIso}T12:00:00`), [todayIso]);

  const dash = useMemo(() => buildDashboard(source.data, { period, owner, product }, today), [source.data, period, owner, product, today]);
  const k = dash.kpis;

  const rows = dash.register.filter(
    (r) =>
      (status === "All" || (status === "Live" ? r.outcome === "In Progress" : r.outcome === status)) &&
      (!stage || r.stage === stage),
  );
  const maxStage = Math.max(1, ...dash.stages.map((s) => s.value));
  const maxMonth = Math.max(1, ...dash.months.map((m) => Math.max(m.invoiced, m.paid)));
  const maxRaised = Math.max(1, ...dash.months.map((m) => m.raised));
  const high = dash.exceptions.filter((e) => e.severity === "high").length;
  const leadName = owner === "all" ? "All deal leads" : source.leads.find((l) => l.id === owner)?.name ?? "";
  const scope = [PERIOD_LABEL[period], leadName, product === "all" ? "All products" : product].join(" · ");

  function downloadCsv() {
    const blob = new Blob([registerCsv(dash.register)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `deal_register_${today.toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <>
      <div className="no-print flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[26px] font-bold leading-tight tracking-tight">Dashboard</h1>
            <p className="text-sm text-muted">As at {longDate(today)} · live from the Deal Suite</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => window.print()} className="h-10 rounded-lg bg-navy px-4 text-sm font-semibold text-white">
              Download report
            </button>
            <button type="button" onClick={downloadCsv} className="h-10 rounded-lg border border-line bg-white px-4 text-sm font-semibold">
              Deal register (CSV)
            </button>
          </div>
        </div>

        {!source.ready ? (
          <p role="status" className="rounded-lg bg-warn-tint px-3 py-2 text-sm text-warn">
            Run <span className="font-mono">supabase/dashboard.sql</span> in Supabase so closed dates and stage odds are recorded. Until then, capital raised and win rate can&rsquo;t be dated.
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="Period" className="flex flex-wrap gap-1 rounded-lg bg-sand-2 p-1 text-sm font-semibold">
            {(Object.keys(PERIOD_LABEL) as Period[]).map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={period === p}
                onClick={() => setPeriod(p)}
                className={`h-9 whitespace-nowrap rounded-md px-3 ${period === p ? "bg-white shadow-sm" : "text-slate"}`}
              >
                {PERIOD_LABEL[p]}
              </button>
            ))}
          </div>
          <select aria-label="Deal lead" value={owner} onChange={(e) => setOwner(e.target.value)} className="h-11 rounded-lg border border-line bg-white px-3 text-sm">
            <option value="all">All deal leads</option>
            {source.leads.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <select aria-label="Product" value={product} onChange={(e) => setProduct(e.target.value)} className="h-11 rounded-lg border border-line bg-white px-3 text-sm">
            <option value="all">All products</option>
            {source.products.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </div>

        <section aria-label="Headline figures" className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3">
          <Kpi label="Live pipeline" value={rShort(k.liveValue)} sub={`${k.liveCount} live ${k.liveCount === 1 ? "deal" : "deals"}`} />
          <Kpi label="Expected fees" value={rShort(k.expected)} sub={`Of ${rShort(k.openOnLive)} open fees, by stage odds`} />
          <Kpi label="Capital raised" value={rShort(k.raised)} sub={`${k.fundedCount} funded · win rate ${pct(k.winRate)}`} tone={k.fundedCount ? "ok" : undefined} />
          <Kpi label="Fees paid" value={rShort(k.paidInPeriod)} sub={`${rShort(k.invoicedInPeriod)} invoiced · ${rShort(k.unpaidInvoiced)} unpaid`} tone={k.unpaidInvoiced ? "warn" : undefined} />
          <Kpi label="Screening SLA breaches" value={String(k.slaBreaches)} sub={`In Lead over ${SCREENING_SLA_DAYS} days`} tone={k.slaBreaches ? "bad" : "ok"} />
          <Kpi label="Exceptions" value={String(dash.exceptions.length)} sub={`${high} urgent · ${k.idle} idle · ${k.noMandate} no mandate`} tone={high ? "bad" : undefined} />
        </section>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[3fr_2fr]">
          <Section title="Pipeline by stage" hint="Live deals. Tap a stage to list its deals below. Expected fees weight open fees by the stage odds.">
            <div className="scroll-x">
              <table className="w-full min-w-[520px] border-collapse text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-1.5 pr-2 font-semibold">Stage</th>
                    <th className="py-1.5 pr-2 font-semibold">Value</th>
                    <th className="py-1.5 pr-2 text-right font-semibold">Deals</th>
                    <th className="py-1.5 pr-2 text-right font-semibold">Avg days</th>
                    <th className="py-1.5 text-right font-semibold">Expected fees</th>
                  </tr>
                </thead>
                <tbody>
                  {dash.stages.map((s) => (
                    <tr
                      key={s.stage}
                      onClick={() => {
                        setStage(stage === s.stage ? null : s.stage);
                        setStatus("Live");
                      }}
                      className={`cursor-pointer border-t border-sand-2 hover:bg-sand ${stage === s.stage ? "bg-gold-tint" : ""}`}
                    >
                      <td className="py-2 pr-2">
                        <span className="font-medium">{s.stage}</span>
                        <span className="ml-1.5 text-xs text-muted">{s.odds}%</span>
                      </td>
                      <td className="w-[42%] py-2 pr-2">
                        <div className="flex items-center gap-2">
                          <div className="h-3 flex-1 rounded-sm bg-sand-2">
                            <div className="h-3 rounded-sm bg-navy" style={{ width: `${(s.value / maxStage) * 100}%` }} />
                          </div>
                          <span className="w-16 text-right font-mono text-xs">{rShort(s.value)}</span>
                        </div>
                      </td>
                      <td className="py-2 pr-2 text-right font-mono">{s.count}</td>
                      <td className={`py-2 pr-2 text-right font-mono ${s.idle ? "text-warn" : ""}`}>{days(s.avgDays)}</td>
                      <td className="py-2 text-right font-mono">{rShort(s.expected)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Section>

          <Section title="Fees by month" hint="Fee lines invoiced and paid, by the month it happened.">
            <div className="flex h-40 items-end gap-1.5" aria-hidden="true">
              {dash.months.map((m) => (
                <div key={m.key} className="flex h-full flex-1 items-end gap-0.5" title={`${m.label}: ${rFull(m.invoiced)} invoiced, ${rFull(m.paid)} paid`}>
                  <div className="flex-1 rounded-t-sm bg-[#e8d8a8]" style={{ height: `${(m.invoiced / maxMonth) * 100}%` }} />
                  <div className="flex-1 rounded-t-sm bg-navy" style={{ height: `${(m.paid / maxMonth) * 100}%` }} />
                </div>
              ))}
            </div>
            <div className="flex gap-1.5 text-[11px] text-muted">
              {dash.months.map((m) => (
                <span key={m.key} className="flex-1 text-center">
                  {m.label}
                </span>
              ))}
            </div>
            <p className="text-xs text-muted">
              <span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-[#e8d8a8] align-middle" />
              Invoiced {rShort(dash.months.reduce((a, m) => a + m.invoiced, 0))}
              <span className="mr-1 ml-4 inline-block h-2.5 w-2.5 rounded-sm bg-navy align-middle" />
              Paid {rShort(dash.months.reduce((a, m) => a + m.paid, 0))}
            </p>
            <table className="sr-only">
              <caption>Fees by month</caption>
              <tbody>
                {dash.months.map((m) => (
                  <tr key={m.key}>
                    <th>{m.label}</th>
                    <td>{rFull(m.invoiced)} invoiced</td>
                    <td>{rFull(m.paid)} paid</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        </div>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-[2fr_3fr]">
          <Section title="Capital raised" hint={`Funded deals by the month they closed. Average ${days(k.daysToFund)} days from opening to funded.`}>
            <div className="flex h-32 items-end gap-1.5" aria-hidden="true">
              {dash.months.map((m) => (
                <div key={m.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${m.label}: ${rFull(m.raised)}, ${m.fundedCount} funded`}>
                  {m.fundedCount ? <span className="text-[10px] text-muted">{rShort(m.raised)}</span> : null}
                  <div className="w-full rounded-t-sm bg-gold" style={{ height: `${(m.raised / maxRaised) * 80}%` }} />
                </div>
              ))}
            </div>
            <div className="flex gap-1.5 text-[11px] text-muted">
              {dash.months.map((m) => (
                <span key={m.key} className="flex-1 text-center">
                  {m.label}
                </span>
              ))}
            </div>
            <ul className="flex flex-col text-sm">
              {dash.closed.slice(0, 6).map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 border-t border-sand-2 py-1.5">
                  <Link href={`/deals/${d.id}`} className="min-w-0 truncate underline-offset-2 hover:underline">
                    {d.client}
                  </Link>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="font-mono text-xs">{rShort(d.amount)}</span>
                    <Pill tone={outcomeTone(d.outcome)}>{d.outcome}</Pill>
                  </span>
                </li>
              ))}
              {!dash.closed.length ? <li className="text-muted">No deals closed in this period.</li> : null}
            </ul>
          </Section>

          <Section title="Exceptions" hint="Ranked: urgent first, then longest outstanding. Includes revenue leakage alerts.">
            {dash.exceptions.length ? (
              <ul className="flex max-h-[360px] flex-col overflow-y-auto text-sm">
                {dash.exceptions.map((e, i) => (
                  <li key={i} className="flex gap-3 border-t border-sand-2 py-2 first:border-t-0">
                    <span className="w-28 shrink-0">
                      <Pill tone={e.severity === "high" ? "bad" : "warn"}>{e.kind}</Pill>
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <Link href={`/deals/${e.dealId}`} className="font-medium underline-offset-2 hover:underline">
                        <span className="font-mono text-xs text-gold-ink">{e.ref}</span> {e.client}
                      </Link>
                      <span className="text-xs text-muted">{e.detail}</span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-lg bg-ok-tint px-3 py-2 text-sm text-ok">No exceptions for the deals in view.</p>
            )}
          </Section>
        </div>

        <Section
          title="Deal register"
          hint={`Screening SLA: a deal should leave Lead within ${SCREENING_SLA_DAYS} days of being opened. Idle: no stage move for ${IDLE_DAYS} days.`}
          action={
            <div className="flex flex-wrap items-center gap-1 text-sm">
              {STATUS.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={status === s}
                  onClick={() => setStatus(s)}
                  className={`h-8 rounded-md px-2.5 ${status === s ? "bg-navy font-semibold text-white" : "text-slate hover:bg-sand"}`}
                >
                  {s}
                </button>
              ))}
              {stage ? (
                <button type="button" onClick={() => setStage(null)} className="h-8 rounded-md border border-line px-2.5 text-xs">
                  {stage} ×
                </button>
              ) : null}
            </div>
          }
        >
          <div className="scroll-x">
            <table className="w-full min-w-[900px] border-collapse text-sm">
              <thead>
                <tr className="bg-navy text-left text-xs text-white">
                  {["Deal", "Client", "Product", "Amount", "Stage", "Lead", "Age", "In stage", "Screening", "Readiness", "Docs", "Mandate", "Expected fee"].map((h, i) => (
                    <th key={h} className={`px-2 py-2 font-semibold ${i === 3 || i >= 6 ? "text-right" : ""} ${i === 8 || i === 11 ? "text-left" : ""}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-sand-2 even:bg-sand/50">
                    <td className="px-2 py-2 font-mono text-xs">
                      <Link href={`/deals/${r.id}`} className="text-gold-ink underline-offset-2 hover:underline">
                        {r.ref}
                      </Link>
                    </td>
                    <td className="max-w-[220px] truncate px-2 py-2">{r.client}</td>
                    <td className="px-2 py-2 text-muted">{r.product ?? "–"}</td>
                    <td className="px-2 py-2 text-right font-mono">{rShort(r.amount)}</td>
                    <td className="px-2 py-2">{r.outcome === "In Progress" ? r.stage : <Pill tone={outcomeTone(r.outcome)}>{r.outcome}</Pill>}</td>
                    <td className="px-2 py-2 text-muted">{r.owner ?? "–"}</td>
                    <td className="px-2 py-2 text-right font-mono">{r.age}</td>
                    <td className={`px-2 py-2 text-right font-mono ${r.outcome === "In Progress" && r.daysInStage > IDLE_DAYS ? "font-bold text-warn" : ""}`}>
                      {r.outcome === "In Progress" ? r.daysInStage : "–"}
                    </td>
                    <td className="px-2 py-2">
                      {r.sla === "Breach" ? <Pill tone="bad">Breach</Pill> : r.sla === "On track" ? <Pill tone="ok">On track</Pill> : <span className="text-xs text-muted">{r.sla}</span>}
                    </td>
                    <td className="px-2 py-2 text-right font-mono">{r.readiness ?? "–"}</td>
                    <td className={`px-2 py-2 text-right font-mono ${r.docsIn !== null && r.docsIn < 1 ? "text-warn" : ""}`}>{r.docsIn === null ? "–" : `${Math.round(r.docsIn * 100)}%`}</td>
                    <td className="px-2 py-2">{r.hasMandate ? <span className="text-xs text-ok">Signed</span> : <span className="text-xs text-warn">None</span>}</td>
                    <td className="px-2 py-2 text-right font-mono">{r.feeExpected ? rShort(r.feeExpected) : "–"}</td>
                  </tr>
                ))}
                {!rows.length ? (
                  <tr>
                    <td colSpan={13} className="px-2 py-4 text-center text-muted">
                      No deals match.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </Section>

        <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
          <Section title="Funders" hint="Submissions made in the period.">
            <FunderTable dash={dash} />
          </Section>
          <Section title="Team" hint="Live pipeline, plus deals funded and fees paid in the period.">
            <TeamTable dash={dash} />
          </Section>
        </div>
      </div>

      <Report dash={dash} scope={scope} today={today} />
    </>
  );
}

function FunderTable({ dash }: { dash: Dashboard }) {
  if (!dash.funders.length) return <p className="text-sm text-muted">No submissions in this period.</p>;
  return (
    <div className="scroll-x">
      <table className="w-full min-w-[460px] border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="py-1.5 pr-2 font-semibold">Funder</th>
            <th className="py-1.5 pr-2 text-right font-semibold">Sent</th>
            <th className="py-1.5 pr-2 text-right font-semibold">Approved</th>
            <th className="py-1.5 pr-2 text-right font-semibold">Declined</th>
            <th className="py-1.5 pr-2 text-right font-semibold">Pending</th>
            <th className="py-1.5 pr-2 text-right font-semibold">Days to decide</th>
            <th className="py-1.5 text-right font-semibold">Approved value</th>
          </tr>
        </thead>
        <tbody>
          {dash.funders.map((f) => (
            <tr key={f.funder} className="border-t border-sand-2">
              <td className="py-2 pr-2 font-medium">{f.funder}</td>
              <td className="py-2 pr-2 text-right font-mono">{f.sent}</td>
              <td className="py-2 pr-2 text-right font-mono text-ok">{f.approved}</td>
              <td className="py-2 pr-2 text-right font-mono">{f.declined}</td>
              <td className="py-2 pr-2 text-right font-mono">{f.pending}</td>
              <td className="py-2 pr-2 text-right font-mono">{days(f.avgDays)}</td>
              <td className="py-2 text-right font-mono">{f.approvedValue ? rShort(f.approvedValue) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TeamTable({ dash }: { dash: Dashboard }) {
  if (!dash.team.length) return <p className="text-sm text-muted">No deals in view.</p>;
  return (
    <div className="scroll-x">
      <table className="w-full min-w-[460px] border-collapse text-sm">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="py-1.5 pr-2 font-semibold">Deal lead</th>
            <th className="py-1.5 pr-2 text-right font-semibold">Live</th>
            <th className="py-1.5 pr-2 text-right font-semibold">Pipeline</th>
            <th className="py-1.5 pr-2 text-right font-semibold">Expected fees</th>
            <th className="py-1.5 pr-2 text-right font-semibold">Funded</th>
            <th className="py-1.5 text-right font-semibold">Fees paid</th>
          </tr>
        </thead>
        <tbody>
          {dash.team.map((t) => (
            <tr key={t.owner} className="border-t border-sand-2">
              <td className="py-2 pr-2 font-medium">{t.owner}</td>
              <td className="py-2 pr-2 text-right font-mono">{t.live}</td>
              <td className="py-2 pr-2 text-right font-mono">{rShort(t.value)}</td>
              <td className="py-2 pr-2 text-right font-mono">{rShort(t.expected)}</td>
              <td className="py-2 pr-2 text-right font-mono">
                {t.funded} · {rShort(t.raised)}
              </td>
              <td className="py-2 text-right font-mono">{rShort(t.paid)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The printed report: A4 landscape on the ScaleForce letterhead. Only shown when printing. */
function Report({ dash, scope, today }: { dash: Dashboard; scope: string; today: Date }) {
  const k = dash.kpis;
  const live = dash.register.filter((r) => r.outcome === "In Progress");
  return (
    <div className="dash-report">
      <header className="dr-letterhead">
        <div>
          <div className="dr-brand">
            SCALEFORCE <span>CAPITAL</span>
          </div>
          <div className="dr-tagline">Specialist Capital Advisory</div>
        </div>
        <div className="dr-right">
          <div>Deal pipeline report</div>
          <div>Private &amp; Confidential</div>
        </div>
      </header>
      <h1 className="dr-title">Deal pipeline report</h1>
      <p className="dr-sub">
        As at {longDate(today)} · {scope}
      </p>
      <div className="dr-kpis">
        {[
          ["Live pipeline", rShort(k.liveValue), `${k.liveCount} deals`],
          ["Expected fees", rShort(k.expected), "By stage odds"],
          ["Capital raised", rShort(k.raised), `${k.fundedCount} funded · ${pct(k.winRate)} win rate`],
          ["Fees paid", rShort(k.paidInPeriod), `${rShort(k.unpaidInvoiced)} invoiced, unpaid`],
          ["SLA breaches", String(k.slaBreaches), `Lead over ${SCREENING_SLA_DAYS} days`],
          ["Exceptions", String(dash.exceptions.length), `${k.idle} idle · ${k.noMandate} no mandate`],
        ].map(([l, v, s]) => (
          <div key={l} className="dr-kpi">
            <div className="dr-kl">{l}</div>
            <div className="dr-kv">{v}</div>
            <div className="dr-ks">{s}</div>
          </div>
        ))}
      </div>

      <div className="dr-two">
        <div>
          <h2 className="dr-h">Pipeline by stage</h2>
          <table className="dr-table">
            <thead>
              <tr>
                <th>Stage</th>
                <th className="r">Odds</th>
                <th className="r">Deals</th>
                <th className="r">Value</th>
                <th className="r">Avg days</th>
                <th className="r">Expected fees</th>
              </tr>
            </thead>
            <tbody>
              {dash.stages.map((s) => (
                <tr key={s.stage}>
                  <td>{s.stage}</td>
                  <td className="r">{s.odds}%</td>
                  <td className="r">{s.count}</td>
                  <td className="r">{rFull(s.value)}</td>
                  <td className="r">{days(s.avgDays)}</td>
                  <td className="r">{rFull(s.expected)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <h2 className="dr-h">Fees and capital by month</h2>
          <table className="dr-table">
            <thead>
              <tr>
                <th>Month</th>
                <th className="r">Invoiced</th>
                <th className="r">Paid</th>
                <th className="r">Capital raised</th>
              </tr>
            </thead>
            <tbody>
              {dash.months.map((m) => (
                <tr key={m.key}>
                  <td>
                    {m.label} {m.key.slice(0, 4)}
                  </td>
                  <td className="r">{m.invoiced ? rFull(m.invoiced) : "–"}</td>
                  <td className="r">{m.paid ? rFull(m.paid) : "–"}</td>
                  <td className="r">{m.raised ? rFull(m.raised) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <h2 className="dr-h">Exceptions</h2>
      {dash.exceptions.length ? (
        <table className="dr-table">
          <thead>
            <tr>
              <th>Deal</th>
              <th>Client</th>
              <th>Issue</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            {dash.exceptions.map((e, i) => (
              <tr key={i}>
                <td>{e.ref}</td>
                <td>{e.client}</td>
                <td className={e.severity === "high" ? "dr-bad" : "dr-warn"}>{e.kind}</td>
                <td>{e.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="dr-ok">No exceptions at the reporting date.</p>
      )}

      <h2 className="dr-h">Live deal register</h2>
      <table className="dr-table">
        <thead>
          <tr>
            <th>Deal</th>
            <th>Client</th>
            <th>Product</th>
            <th className="r">Amount</th>
            <th>Stage</th>
            <th>Lead</th>
            <th className="r">Age (d)</th>
            <th className="r">In stage (d)</th>
            <th>Screening</th>
            <th>Mandate</th>
            <th className="r">Expected fee</th>
          </tr>
        </thead>
        <tbody>
          {live.map((r) => (
            <tr key={r.id}>
              <td>{r.ref}</td>
              <td>{r.client}</td>
              <td>{r.product ?? "–"}</td>
              <td className="r">{rFull(r.amount)}</td>
              <td>{r.stage}</td>
              <td>{r.owner ?? "–"}</td>
              <td className="r">{r.age}</td>
              <td className={`r ${r.daysInStage > IDLE_DAYS ? "dr-warn" : ""}`}>{r.daysInStage}</td>
              <td className={r.sla === "Breach" ? "dr-bad" : ""}>{r.sla}</td>
              <td>{r.hasMandate ? "Signed" : "None"}</td>
              <td className="r">{r.feeExpected ? rFull(r.feeExpected) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {dash.funders.length ? (
        <>
          <h2 className="dr-h">Funders</h2>
          <table className="dr-table">
            <thead>
              <tr>
                <th>Funder</th>
                <th className="r">Sent</th>
                <th className="r">Approved</th>
                <th className="r">Declined</th>
                <th className="r">Pending</th>
                <th className="r">Days to decide</th>
                <th className="r">Approved value</th>
              </tr>
            </thead>
            <tbody>
              {dash.funders.map((f) => (
                <tr key={f.funder}>
                  <td>{f.funder}</td>
                  <td className="r">{f.sent}</td>
                  <td className="r">{f.approved}</td>
                  <td className="r">{f.declined}</td>
                  <td className="r">{f.pending}</td>
                  <td className="r">{days(f.avgDays)}</td>
                  <td className="r">{f.approvedValue ? rFull(f.approvedValue) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}

      <p className="dr-foot">
        Generated from the ScaleForce Deal Suite. Screening SLA: a deal should leave Lead within {SCREENING_SLA_DAYS} days of being opened. Idle: no stage move for {IDLE_DAYS} days. Expected fees are open fee lines on live deals, weighted by stage odds ({dash.stages.map((s) => `${s.stage} ${s.odds}%`).join(", ")}). Internal and unaudited.
      </p>
    </div>
  );
}
