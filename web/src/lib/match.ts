/**
 * Funder matching.
 *
 * Every funder is on one of two routes:
 *   fast_track  decides mainly on bank statements (e.g. Merchant Capital up to
 *               R5m). Little structuring: submit quickly, success fee only.
 *   structured  banks and institutions that need financials, security and
 *               structuring. The readiness work this takes is billable.
 *
 * Each funder is tested in three layers against what the Deal Suite knows
 * about the deal:
 *   1. pass/fail checks: product, ticket, months trading, monthly turnover,
 *      returned debits, months of statements, security, readiness score
 *   2. documents the funder decides on: on file, missing, or to confirm
 *   3. the result: eligible, close (nothing fails, something to close or
 *      confirm), blocked (a check fails), or unknown (no rules filled in)
 * Missing information is reported as such, never as a fail.
 */

export type Route = "fast_track" | "structured";
export const ROUTE_LABEL: Record<Route, string> = { fast_track: "Fast track", structured: "Structured" };

export const DOC_CODES = {
  bank_statements: "Bank statements",
  afs: "Annual financial statements",
  mgmt_accounts: "Management accounts",
  projections: "Cash flow projections",
  security: "Security offered",
  valuation: "Property valuation",
  tax_clearance: "Tax compliance (SARS PIN)",
  bbbee: "B-BBEE certificate",
  rental_schedule: "Rental schedule",
} as const;
export type DocCode = keyof typeof DOC_CODES;

/** Reads a document requirement typed as a code or in words ("AFS 3yr", "Bank statements"). */
export function docCode(text: string): DocCode | null {
  const t = text.toLowerCase();
  if ((Object.keys(DOC_CODES) as DocCode[]).includes(t as DocCode)) return t as DocCode;
  if (/bank|statement/.test(t) && !/financial/.test(t)) return "bank_statements";
  if (/afs|annual|financial statement|audited/.test(t)) return "afs";
  if (/mgmt|management/.test(t)) return "mgmt_accounts";
  if (/projection|forecast|cash ?flow/.test(t)) return "projections";
  if (/valuation/.test(t)) return "valuation";
  if (/security|surety|collateral/.test(t)) return "security";
  if (/tax|sars/.test(t)) return "tax_clearance";
  if (/bbbee|b-bbee|bee/.test(t)) return "bbbee";
  if (/rent/.test(t)) return "rental_schedule";
  return null;
}

export type FunderRules = {
  id: string;
  name: string;
  route: Route | null;
  instruments: string[];
  minAmount: number | null;
  maxAmount: number | null;
  minReadinessScore: number | null;
  minTradingMonths: number | null;
  minMonthlyTurnover: number | null;
  maxRdCount: number | null;
  statementMonths: number | null;
  securityRequired: boolean | null;
  turnaroundDays: number | null;
  requiredDocs: string[];
  testsHardest: string | null;
  criteriaConfirmed: boolean;
};

export type Evidence = "yes" | "no" | "unknown";

export type DealFacts = {
  product: string | null;
  amount: number;
  score: number | null;
  tradingMonths: number | null;
  avgMonthlyCredits: number | null;
  rdCount: number | null;
  statementMonths: number | null;
  docs: Record<DocCode, Evidence>;
};

export type GateResult = "pass" | "fail" | "unknown";
export type Gate = { label: string; result: GateResult; detail: string };
export type Verdict = "eligible" | "close" | "blocked" | "unknown";

export type FunderMatch = {
  funder: FunderRules;
  verdict: Verdict;
  gates: Gate[];
  docsMissing: DocCode[];
  docsToConfirm: DocCode[];
  docsOnFile: DocCode[];
};

export const VERDICT_LABEL: Record<Verdict, { label: string; tone: "ok" | "gold" | "bad" | "neutral" }> = {
  eligible: { label: "Ready to submit", tone: "ok" },
  close: { label: "Close", tone: "gold" },
  blocked: { label: "Doesn't fit", tone: "bad" },
  unknown: { label: "Rules not filled in", tone: "neutral" },
};
const VERDICT_ORDER: Record<Verdict, number> = { eligible: 0, close: 1, blocked: 2, unknown: 3 };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");

export function productMatches(product: string | null, instruments: string[]): boolean | null {
  if (!product || instruments.length === 0) return null;
  const p = norm(product);
  return instruments.some((i) => {
    const n = norm(i);
    return n.length > 0 && (p.includes(n) || n.includes(p));
  });
}

export function matchFunder(f: FunderRules, d: DealFacts, rand: (n: number) => string): FunderMatch {
  const gates: Gate[] = [];
  const gate = (label: string, result: GateResult, detail: string) => gates.push({ label, result, detail });

  const product = productMatches(d.product, f.instruments);
  if (product !== null)
    gate("Product", product ? "pass" : "fail", product ? `Offers ${d.product?.toLowerCase()}` : `Doesn't list ${d.product?.toLowerCase()}`);

  if (f.minAmount !== null || f.maxAmount !== null) {
    const ok = (f.minAmount === null || d.amount >= f.minAmount) && (f.maxAmount === null || d.amount <= f.maxAmount);
    const range = f.minAmount !== null && f.maxAmount !== null ? `${rand(f.minAmount)} to ${rand(f.maxAmount)}` : f.maxAmount !== null ? `up to ${rand(f.maxAmount)}` : `from ${rand(f.minAmount!)}`;
    gate("Ticket", ok ? "pass" : "fail", `${rand(d.amount)} against their ${range}`);
  }

  if (f.minTradingMonths !== null) {
    if (d.tradingMonths === null) gate("Trading history", "unknown", `Needs ${f.minTradingMonths} months; years in business not on the Fact Sheet`);
    else gate("Trading history", d.tradingMonths >= f.minTradingMonths ? "pass" : "fail", `${Math.round(d.tradingMonths)} months trading; they need ${f.minTradingMonths}`);
  }

  if (f.minMonthlyTurnover !== null) {
    if (d.avgMonthlyCredits === null) gate("Monthly turnover", "unknown", `Needs ${rand(f.minMonthlyTurnover)} a month; bank statements not analysed yet`);
    else gate("Monthly turnover", d.avgMonthlyCredits >= f.minMonthlyTurnover ? "pass" : "fail", `${rand(d.avgMonthlyCredits)} average monthly credits; they need ${rand(f.minMonthlyTurnover)}`);
  }

  if (f.maxRdCount !== null) {
    if (d.rdCount === null) gate("Returned debits", "unknown", `At most ${f.maxRdCount}; not counted yet`);
    else gate("Returned debits", d.rdCount <= f.maxRdCount ? "pass" : "fail", `${d.rdCount} returned debits; they allow ${f.maxRdCount}`);
  }

  if (f.statementMonths !== null) {
    if (d.statementMonths === null) gate("Bank statements", "unknown", `They want ${f.statementMonths} months; none reviewed yet`);
    else gate("Bank statements", d.statementMonths >= f.statementMonths ? "pass" : "fail", `${d.statementMonths} months reviewed; they want ${f.statementMonths}`);
  }

  if (f.securityRequired) {
    const s = d.docs.security;
    gate("Security", s === "yes" ? "pass" : s === "no" ? "fail" : "unknown", s === "yes" ? "Security cover confirmed in readiness" : s === "no" ? "Readiness shows security is thin" : "They need security; not assessed yet");
  }

  if (f.minReadinessScore !== null) {
    if (d.score === null) gate("Readiness", "unknown", `Their minimum is ${f.minReadinessScore}; no readiness score yet`);
    else gate("Readiness", d.score >= f.minReadinessScore ? "pass" : "fail", `Score ${d.score}; their minimum is ${f.minReadinessScore}`);
  }

  const codes = [...new Set(f.requiredDocs.map(docCode).filter((c): c is DocCode => c !== null))];
  const docsOnFile = codes.filter((c) => d.docs[c] === "yes");
  const docsMissing = codes.filter((c) => d.docs[c] === "no");
  const docsToConfirm = codes.filter((c) => d.docs[c] === "unknown");

  let verdict: Verdict;
  if (!gates.length && !codes.length) verdict = "unknown";
  else if (gates.some((g) => g.result === "fail")) verdict = "blocked";
  else if (gates.some((g) => g.result === "unknown") || docsMissing.length || docsToConfirm.length) verdict = "close";
  else verdict = "eligible";

  return { funder: f, verdict, gates, docsMissing, docsToConfirm, docsOnFile };
}

export type RouteAdvice = {
  route: Route | null;
  headline: string;
  detail: string;
};

/** Ranks the panel and says which route the deal should take. */
export function matchPanel(funders: FunderRules[], d: DealFacts, rand: (n: number) => string) {
  const matches = funders
    .map((f) => matchFunder(f, d, rand))
    .sort(
      (a, b) =>
        VERDICT_ORDER[a.verdict] - VERDICT_ORDER[b.verdict] ||
        Number(b.funder.route === "fast_track") - Number(a.funder.route === "fast_track") ||
        a.funder.name.localeCompare(b.funder.name),
    );
  const fast = matches.filter((m) => m.funder.route === "fast_track" && (m.verdict === "eligible" || m.verdict === "close"));
  const structured = matches.filter((m) => m.funder.route === "structured" && (m.verdict === "eligible" || m.verdict === "close"));
  const names = (ms: FunderMatch[]) => ms.slice(0, 3).map((m) => m.funder.name).join(", ");

  let advice: RouteAdvice;
  if (fast.length) {
    const ready = fast.filter((m) => m.verdict === "eligible");
    advice = {
      route: "fast_track",
      headline: "Fast track available",
      detail: ready.length
        ? `${names(ready)} can take this on bank statements now. No retainer needed: submit and earn the success fee.`
        : `${names(fast)} could take this on bank statements once the open items below are closed. No retainer needed.`,
    };
  } else if (structured.length) {
    advice = {
      route: "structured",
      headline: "Structured route: readiness work needed",
      detail: `${names(structured)} fit once the gaps are closed. Price the work as a retainer from the readiness hours.`,
    };
  } else if (matches.some((m) => m.verdict === "blocked")) {
    advice = { route: null, headline: "No funder on the panel fits yet", detail: "Every funder with rules filled in fails at least one check. See the reasons below, or add a funder." };
  } else {
    advice = { route: null, headline: "Fill in funder rules to match", detail: "None of the panel has rules on file yet." };
  }
  return { matches, advice };
}
