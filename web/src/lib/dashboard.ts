import { ledger, type Retainer, type TimeEntry } from "@/lib/retainer";

/**
 * Deal Suite dashboard: every figure is worked out here from the rows
 * Supabase holds (deals, fees, mandates, submissions, revenue alerts), so the
 * page can re-filter instantly. Ported from the Streamlit Deal Lifecycle
 * Dashboard and extended with revenue, closed deals, leakage and funders.
 */

export const LIVE_STAGES = ["Lead", "Intake", "Due Diligence", "Credit Committee", "Lender Placement"] as const;
export const DEFAULT_ODDS: Record<string, number> = {
  Lead: 10,
  Intake: 20,
  "Due Diligence": 40,
  "Credit Committee": 60,
  "Lender Placement": 80,
};
export const SCREENING_SLA_DAYS = 7; // a new deal should leave Lead within a week
export const IDLE_DAYS = 30;         // no stage move for a month

export type DashDeal = {
  id: string;
  ref: string;
  name: string;
  client: string;
  product: string | null;
  amount: number;
  stage: string;
  outcome: "In Progress" | "Funded" | "Declined" | "Withdrawn";
  ownerId: string | null;
  owner: string | null;
  funder: string | null;
  createdAt: string;       // ISO
  stageEnteredAt: string;  // ISO
  closedOn: string | null; // YYYY-MM-DD
  readiness: number | null;
  hasMandate: boolean;
};
export type DashFee = {
  dealId: string;
  amount: number;
  invoicedOn: string | null;
  paidOn: string | null;
  kind?: string;
};
export type DashRetainer = {
  dealId: string;
  retainer: Retainer;
  entries: TimeEntry[];
  lines: { kind: "retainer" | "overage"; periodMonth: string | null }[];
};
export type DashSubmission = {
  dealId: string;
  funder: string;
  status: string;
  submittedOn: string | null;
  decisionOn: string | null;
  amountOffered: number | null;
  accepted: boolean;
};
export type DashAlert = {
  dealId: string;
  kind: "not_invoiced" | "overdue" | "exclusivity_ending" | "in_tail";
  message: string;
  since: string | null;
  amount: number | null;
};
export type DashData = {
  deals: DashDeal[];
  fees: DashFee[];
  submissions: DashSubmission[];
  alerts: DashAlert[];
  odds: Record<string, number>;
  retainers?: DashRetainer[];
  docs?: { dealId: string; label: string; status: string; requestedOn: string | null; required: boolean }[];
};
export const DOCS_CHASE_DAYS = 14; // a requested document still not in after two weeks

export type Period = "ytd" | "qtd" | "12m" | "all";
export const PERIOD_LABEL: Record<Period, string> = {
  ytd: "Year to date",
  qtd: "This quarter",
  "12m": "Last 12 months",
  all: "All time",
};
export type Filters = { period: Period; owner: string; product: string };

// ── Dates ──────────────────────────────────────────────────────────────────
const day = 86_400_000;
const toDate = (s: string) => new Date(s.length === 10 ? `${s}T00:00:00` : s);
export const daysBetween = (a: Date, b: Date) => Math.floor((b.getTime() - a.getTime()) / day);
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function periodStart(p: Period, today: Date): Date | null {
  const y = today.getFullYear();
  if (p === "ytd") return new Date(y, 0, 1);
  if (p === "qtd") return new Date(y, Math.floor(today.getMonth() / 3) * 3, 1);
  if (p === "12m") return new Date(y, today.getMonth() - 11, 1);
  return null;
}
const inPeriod = (s: string | null, start: Date | null, today: Date) =>
  !!s && (!start || toDate(s) >= start) && toDate(s) <= new Date(today.getTime() + day);

/** Month buckets for the charts: the period's months, at least 6 and at most 12. */
export function monthBuckets(p: Period, today: Date): { key: string; label: string }[] {
  const start = periodStart(p, today);
  let n = start ? (today.getFullYear() - start.getFullYear()) * 12 + today.getMonth() - start.getMonth() + 1 : 12;
  n = Math.min(12, Math.max(6, n));
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth() - (n - 1 - i), 1);
    return { key: ymd(d).slice(0, 7), label: d.toLocaleDateString("en-GB", { month: "short" }) };
  });
}

// ── Money ──────────────────────────────────────────────────────────────────
export function rShort(v: number): string {
  const a = Math.abs(v);
  const sign = v < 0 ? "−" : "";
  const t = (s: string) => (s.includes(".") ? s.replace(/\.?0+$/, "") : s);
  if (a >= 1_000_000) return `${sign}R${t((a / 1_000_000).toFixed(a >= 100_000_000 ? 0 : 1))}m`;
  if (a >= 1_000) return `${sign}R${t((a / 1_000).toFixed(0))}k`;
  return `${sign}R${Math.round(a)}`;
}
export const rFull = (v: number) => `R ${Math.round(v).toLocaleString("en-US").replace(/,/g, " ")}`;

// ── The model ──────────────────────────────────────────────────────────────
export type Exception = {
  severity: "high" | "medium";
  kind: string;
  dealId: string;
  ref: string;
  client: string;
  detail: string;
  days: number;
};

export type RegisterRow = DashDeal & {
  age: number;
  daysInStage: number;
  sla: "Breach" | "On track" | "Passed" | "–";
  feeOpen: number;      // unpaid fee lines
  feeExpected: number;  // weighted by stage odds
  docsIn: number | null; // documents checklist: share received (null = not started)
};

export function buildDashboard(data: DashData, f: Filters, today: Date = new Date()) {
  const odds = { ...DEFAULT_ODDS, ...(data.odds ?? {}) };
  const start = periodStart(f.period, today);
  const deals = data.deals.filter(
    (d) => (f.owner === "all" || d.ownerId === f.owner) && (f.product === "all" || (d.product ?? "") === f.product),
  );
  const ids = new Set(deals.map((d) => d.id));
  const fees = data.fees.filter((x) => ids.has(x.dealId));
  const subs = data.submissions.filter((s) => ids.has(s.dealId));
  const byDeal = new Map(deals.map((d) => [d.id, d]));

  const openFee = new Map<string, number>();
  for (const x of fees) if (!x.paidOn) openFee.set(x.dealId, (openFee.get(x.dealId) ?? 0) + x.amount);

  // Register
  const register: RegisterRow[] = deals.map((d) => {
    const age = daysBetween(toDate(d.createdAt), today);
    const daysInStage = daysBetween(toDate(d.stageEnteredAt), today);
    const live = d.outcome === "In Progress";
    const sla: RegisterRow["sla"] = !live
      ? "–"
      : d.stage !== "Lead"
        ? "Passed"
        : age > SCREENING_SLA_DAYS
          ? "Breach"
          : "On track";
    const feeOpen = openFee.get(d.id) ?? 0;
    const docs = (data.docs ?? []).filter((x) => x.dealId === d.id && x.required);
    const docsIn = docs.length ? docs.filter((x) => ["received", "checked", "na"].includes(x.status)).length / docs.length : null;
    return { ...d, age, daysInStage, sla, feeOpen, feeExpected: live ? (feeOpen * (odds[d.stage] ?? 0)) / 100 : 0, docsIn };
  });
  const live = register.filter((d) => d.outcome === "In Progress");

  // Closed in period
  const closed = register.filter((d) => d.outcome !== "In Progress" && inPeriod(d.closedOn, start, today));
  const funded = closed.filter((d) => d.outcome === "Funded");
  const raisedOf = (d: DashDeal) => {
    const acc = subs.find((s) => s.dealId === d.id && s.accepted && s.amountOffered);
    return acc?.amountOffered ?? d.amount;
  };
  const raised = funded.reduce((a, d) => a + raisedOf(d), 0);
  const winRate = closed.length ? funded.length / closed.length : null;
  const daysToFund = funded.length
    ? funded.reduce((a, d) => a + daysBetween(toDate(d.createdAt), toDate(d.closedOn!)), 0) / funded.length
    : null;

  // Fees
  const paidInPeriod = fees.filter((x) => inPeriod(x.paidOn, start, today)).reduce((a, x) => a + x.amount, 0);
  const invoicedInPeriod = fees.filter((x) => inPeriod(x.invoicedOn, start, today)).reduce((a, x) => a + x.amount, 0);
  const unpaidInvoiced = fees.filter((x) => x.invoicedOn && !x.paidOn).reduce((a, x) => a + x.amount, 0);
  const expected = live.reduce((a, d) => a + d.feeExpected, 0);
  const openOnLive = live.reduce((a, d) => a + d.feeOpen, 0);

  // Stages
  const stages = LIVE_STAGES.map((s) => {
    const rows = live.filter((d) => d.stage === s);
    return {
      stage: s,
      odds: odds[s] ?? 0,
      count: rows.length,
      value: rows.reduce((a, d) => a + d.amount, 0),
      avgDays: rows.length ? rows.reduce((a, d) => a + d.daysInStage, 0) / rows.length : null,
      idle: rows.filter((d) => d.daysInStage > IDLE_DAYS).length,
      expected: rows.reduce((a, d) => a + d.feeExpected, 0),
    };
  });

  // Months
  const months = monthBuckets(f.period, today).map((m) => {
    const inMonth = (s: string | null) => !!s && s.slice(0, 7) === m.key;
    const fundedM = register.filter((d) => d.outcome === "Funded" && inMonth(d.closedOn));
    return {
      ...m,
      invoiced: fees.filter((x) => inMonth(x.invoicedOn)).reduce((a, x) => a + x.amount, 0),
      paid: fees.filter((x) => inMonth(x.paidOn)).reduce((a, x) => a + x.amount, 0),
      raised: fundedM.reduce((a, d) => a + raisedOf(d), 0),
      fundedCount: fundedM.length,
    };
  });

  // Exceptions (ranked: high first, then most days)
  const ex: Exception[] = [];
  for (const d of live) {
    if (d.sla === "Breach")
      ex.push({ severity: "high", kind: "Screening SLA", dealId: d.id, ref: d.ref, client: d.client, detail: `Still in Lead ${d.age} days after it was opened (SLA ${SCREENING_SLA_DAYS} days)`, days: d.age - SCREENING_SLA_DAYS });
    if (d.daysInStage > IDLE_DAYS)
      ex.push({ severity: "medium", kind: "Idle deal", dealId: d.id, ref: d.ref, client: d.client, detail: `No stage move for ${d.daysInStage} days (in ${d.stage})`, days: d.daysInStage - IDLE_DAYS });
    if (!d.hasMandate && LIVE_STAGES.indexOf(d.stage as (typeof LIVE_STAGES)[number]) >= 2)
      ex.push({ severity: "high", kind: "No mandate", dealId: d.id, ref: d.ref, client: d.client, detail: `In ${d.stage} with no signed mandate: fee at risk`, days: d.daysInStage });
  }
  const alertKind = { overdue: "Invoice overdue", not_invoiced: "Not invoiced", exclusivity_ending: "Exclusivity ending", in_tail: "In tail period" } as const;
  for (const a of data.alerts) {
    const d = byDeal.get(a.dealId);
    if (!d) continue;
    ex.push({
      severity: a.kind === "overdue" || a.kind === "not_invoiced" ? "high" : "medium",
      kind: alertKind[a.kind],
      dealId: d.id,
      ref: d.ref,
      client: d.client,
      detail: a.message + (a.amount ? ` (${rShort(a.amount)})` : ""),
      days: a.since ? Math.max(0, daysBetween(toDate(a.since), today)) : 0,
    });
  }
  // Documents requested from the client and still not in after two weeks
  for (const d of live) {
    const late = (data.docs ?? []).filter(
      (x) => x.dealId === d.id && x.required && x.status === "requested" && x.requestedOn && daysBetween(toDate(x.requestedOn), today) > DOCS_CHASE_DAYS,
    );
    if (!late.length) continue;
    const oldest = Math.max(...late.map((x) => daysBetween(toDate(x.requestedOn!), today)));
    ex.push({
      severity: d.stage === "Credit Committee" || d.stage === "Due Diligence" ? "high" : "medium",
      kind: "Documents outstanding",
      dealId: d.id,
      ref: d.ref,
      client: d.client,
      detail: `${late.length} requested ${late.length === 1 ? "document" : "documents"} not in after ${DOCS_CHASE_DAYS} days (oldest ${oldest} days): ${late.slice(0, 3).map((x) => x.label).join("; ")}${late.length > 3 ? "…" : ""}`,
      days: oldest - DOCS_CHASE_DAYS,
    });
  }

  // Retainers: months not billed, overage not billed
  const todayIso = ymd(today);
  for (const rt of data.retainers ?? []) {
    const d = byDeal.get(rt.dealId);
    if (!d || rt.retainer.status !== "active") continue;
    const lines = rt.lines.map((x, i) => ({ id: String(i), kind: x.kind, periodMonth: x.periodMonth, amount: 0, description: "", invoicedOn: null, paidOn: null }));
    for (const m of ledger(rt.retainer, rt.entries, lines, todayIso)) {
      if (!m.retainerLine)
        ex.push({ severity: "high", kind: "Retainer not billed", dealId: d.id, ref: d.ref, client: d.client, detail: `${m.label} retainer (${rShort(m.retainerFee)}) not added to invoices`, days: daysBetween(toDate(`${m.key}-01`), today) });
      if (m.overageBillable > 0 && !m.overageLine)
        ex.push({ severity: "high", kind: "Overage not billed", dealId: d.id, ref: d.ref, client: d.client, detail: `${m.overageBillable} h over the bank in ${m.label} (${rShort(m.overageFee)})`, days: daysBetween(toDate(`${m.key}-01`), today) });
      if (m.overageOverCap > 0)
        ex.push({ severity: "medium", kind: "Over the cap", dealId: d.id, ref: d.ref, client: d.client, detail: `${m.overageOverCap} h beyond the overage cap in ${m.label}: get the client's approval to bill`, days: daysBetween(toDate(`${m.key}-01`), today) });
    }
  }
  ex.sort((a, b) => (a.severity === b.severity ? b.days - a.days : a.severity === "high" ? -1 : 1));

  // Funders (submissions made in the period)
  const fmap = new Map<string, { funder: string; sent: number; approved: number; declined: number; pending: number; decisionDays: number[]; approvedValue: number }>();
  for (const s of subs) {
    if (s.status === "Preparing" || !inPeriod(s.submittedOn, start, today)) continue;
    const r = fmap.get(s.funder) ?? { funder: s.funder, sent: 0, approved: 0, declined: 0, pending: 0, decisionDays: [], approvedValue: 0 };
    r.sent += 1;
    if (s.status === "Approved") {
      r.approved += 1;
      r.approvedValue += s.amountOffered ?? 0;
    } else if (s.status === "Declined") r.declined += 1;
    else if (s.status === "Submitted" || s.status === "Info requested") r.pending += 1;
    if (s.submittedOn && s.decisionOn && (s.status === "Approved" || s.status === "Declined"))
      r.decisionDays.push(daysBetween(toDate(s.submittedOn), toDate(s.decisionOn)));
    fmap.set(s.funder, r);
  }
  const funders = [...fmap.values()]
    .map((r) => ({ ...r, avgDays: r.decisionDays.length ? r.decisionDays.reduce((a, x) => a + x, 0) / r.decisionDays.length : null }))
    .sort((a, b) => b.sent - a.sent || a.funder.localeCompare(b.funder));

  // Team
  const tmap = new Map<string, { owner: string; live: number; value: number; expected: number; funded: number; raised: number; paid: number }>();
  const ownerKey = (d: DashDeal) => d.owner ?? "Unassigned";
  for (const d of register) {
    const r = tmap.get(ownerKey(d)) ?? { owner: ownerKey(d), live: 0, value: 0, expected: 0, funded: 0, raised: 0, paid: 0 };
    if (d.outcome === "In Progress") {
      r.live += 1;
      r.value += d.amount;
      r.expected += d.feeExpected;
    }
    if (d.outcome === "Funded" && inPeriod(d.closedOn, start, today)) {
      r.funded += 1;
      r.raised += raisedOf(d);
    }
    r.paid += fees.filter((x) => x.dealId === d.id && inPeriod(x.paidOn, start, today)).reduce((a, x) => a + x.amount, 0);
    tmap.set(ownerKey(d), r);
  }
  const team = [...tmap.values()].filter((r) => r.live || r.funded || r.paid).sort((a, b) => b.value - a.value);

  return {
    register: register.sort(
      (a, b) =>
        Number(b.outcome === "In Progress") - Number(a.outcome === "In Progress") ||
        LIVE_STAGES.indexOf(b.stage as (typeof LIVE_STAGES)[number]) - LIVE_STAGES.indexOf(a.stage as (typeof LIVE_STAGES)[number]) ||
        b.age - a.age,
    ),
    kpis: {
      liveCount: live.length,
      liveValue: live.reduce((a, d) => a + d.amount, 0),
      expected,
      openOnLive,
      raised,
      fundedCount: funded.length,
      closedCount: closed.length,
      winRate,
      daysToFund,
      paidInPeriod,
      invoicedInPeriod,
      unpaidInvoiced,
      slaBreaches: live.filter((d) => d.sla === "Breach").length,
      idle: live.filter((d) => d.daysInStage > IDLE_DAYS).length,
      noMandate: live.filter((d) => !d.hasMandate).length,
    },
    stages,
    months,
    exceptions: ex,
    funders,
    team,
    closed,
  };
}

export type Dashboard = ReturnType<typeof buildDashboard>;

export function registerCsv(rows: RegisterRow[]): string {
  const head = ["Deal", "Client", "Product", "Amount (R)", "Stage", "Outcome", "Deal lead", "Age (days)", "Days in stage", "Screening SLA", "Readiness", "Documents in (%)", "Mandate", "Open fees (R)", "Expected fees (R)", "Closed on"];
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [head, ...rows.map((r) => [r.ref, r.client, r.product, Math.round(r.amount), r.stage, r.outcome, r.owner, r.age, r.daysInStage, r.sla, r.readiness, r.docsIn === null ? "" : Math.round(r.docsIn * 100), r.hasMandate ? "Signed" : "None", Math.round(r.feeOpen), Math.round(r.feeExpected), r.closedOn])]
    .map((row) => row.map(esc).join(","))
    .join("\n");
}
