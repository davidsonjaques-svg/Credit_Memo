import "server-only";
import type { PortalContact, PublishedUpdate } from "@/lib/portal";
import type { Answer, ReadinessConfig } from "@/lib/readiness";
import { createClient } from "@/lib/supabase/server";

import {
  STAGES,
  OUTCOMES,
  PRODUCTS,
  type Milestone,
  type Outcome,
  type Stage,
  type SubmissionStatus,
} from "@/lib/constants";

export { STAGES, OUTCOMES, PRODUCTS };
export type { Stage, Outcome };

export type TeamMember = { id: string; fullName: string };
export type ClientOption = { id: string; legalName: string };

export type Member = {
  id: string;
  fullName: string;
  role: string;
  email: string | null;
};

export type PipelineDeal = {
  id: string;
  dealRef: string;
  dealName: string;
  client: string;
  product: string | null;
  funder: string | null;
  funderId: string | null;
  fundingRequired: number;
  stage: Stage;
  outcome: string;
  owner: string | null;
  ownerId: string | null;
  notes: string | null;
  daysInStage: number;
  rating: string | null;
  riskScore: number | null;
  highFlags: number;
  runCount: number;
  updatedAt: string;
};

export type TrailEvent = {
  at: string;
  source: "Stage" | "Activity" | "Note";
  text: string;
  who: string | null;
};

type PipelineRow = {
  id: string;
  deal_ref: string;
  deal_name: string;
  client: string;
  product: string | null;
  funder: string | null;
  funder_id: string | null;
  funding_required: number | string | null;
  stage: Stage;
  outcome: string;
  owner: string | null;
  owner_id: string | null;
  notes: string | null;
  days_in_stage: number | null;
  rating: string | null;
  risk_score: number | string | null;
  high_flags: number | string | null;
  run_count: number | string | null;
  updated_at: string;
};

function toDeal(r: PipelineRow): PipelineDeal {
  return {
    id: r.id,
    dealRef: r.deal_ref,
    dealName: r.deal_name,
    client: r.client,
    product: r.product,
    funder: r.funder,
    funderId: r.funder_id,
    fundingRequired: Number(r.funding_required ?? 0),
    stage: r.stage,
    outcome: r.outcome,
    owner: r.owner,
    ownerId: r.owner_id,
    notes: r.notes,
    daysInStage: Number(r.days_in_stage ?? 0),
    rating: r.rating,
    riskScore: r.risk_score === null ? null : Number(r.risk_score),
    highFlags: Number(r.high_flags ?? 0),
    runCount: Number(r.run_count ?? 0),
    updatedAt: r.updated_at,
  };
}

/** The signed-in user's team record, or null if their login isn't linked to one yet. */
export async function getMember(): Promise<{ email: string | null; member: Member | null }> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const user = auth.user;
  if (!user) return { email: null, member: null };

  const { data } = await supabase
    .from("members")
    .select("id, full_name, role, email")
    .eq("user_id", user.id)
    .maybeSingle();

  return {
    email: user.email ?? null,
    member: data ? { id: data.id, fullName: data.full_name, role: data.role, email: data.email } : null,
  };
}

/** Every deal the signed-in user's organisation can see. RLS does the filtering. */
export async function getPipeline(): Promise<PipelineDeal[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("v_pipeline")
    .select(
      "id, deal_ref, deal_name, client, product, funder, funding_required, stage, outcome, owner, owner_id, notes, days_in_stage, rating, risk_score, high_flags, run_count, updated_at, funder_id",
    )
    .order("updated_at", { ascending: false });

  if (error) throw new Error(`Could not load the pipeline: ${error.message}`);
  return (data as PipelineRow[]).map(toDeal);
}

export async function getDeal(id: string): Promise<{
  deal: PipelineDeal;
  trail: TrailEvent[];
  recommendation: string | null;
} | null> {
  const supabase = await createClient();

  const { data: row } = await supabase
    .from("v_pipeline")
    .select(
      "id, deal_ref, deal_name, client, product, funder, funding_required, stage, outcome, owner, owner_id, notes, days_in_stage, rating, risk_score, high_flags, run_count, updated_at, last_run_id, funder_id",
    )
    .eq("id", id)
    .maybeSingle();
  if (!row) return null;

  const [stages, activity, run] = await Promise.all([
    supabase
      .from("deal_stage_history")
      .select("from_stage, to_stage, changed_at, members:changed_by(full_name)")
      .eq("deal_id", id)
      .order("changed_at", { ascending: false }),
    supabase
      .from("activity_log")
      .select("action, detail, created_at, members:actor(full_name)")
      .eq("deal_id", id)
      .order("created_at", { ascending: false })
      .limit(50),
    row.last_run_id
      ? supabase
          .from("assessment_runs")
          .select("recommendation")
          .eq("id", row.last_run_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const nameOf = (m: unknown): string | null => {
    const one = Array.isArray(m) ? m[0] : m;
    return one && typeof one === "object" && "full_name" in one
      ? String((one as { full_name: string }).full_name)
      : null;
  };

  const trail: TrailEvent[] = [
    ...(stages.data ?? []).map((s) => ({
      at: s.changed_at as string,
      source: "Stage" as const,
      text: s.from_stage ? `Moved from ${s.from_stage} to ${s.to_stage}` : `Deal opened at ${s.to_stage}`,
      who: nameOf(s.members),
    })),
    ...(activity.data ?? []).map((a) => ({
      at: a.created_at as string,
      source: (a.action === "note.added" ? "Note" : "Activity") as TrailEvent["source"],
      text: describe(a.action as string, a.detail as Record<string, unknown> | null),
      who: nameOf(a.members),
    })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));

  return {
    deal: toDeal(row as PipelineRow),
    trail,
    recommendation: (run.data as { recommendation: string | null } | null)?.recommendation ?? null,
  };
}

/** Plain-English line for an activity_log row. */
function describe(action: string, detail: Record<string, unknown> | null): string {
  const d = detail ?? {};
  switch (action) {
    case "note.added":
      return String(d.text ?? "");
    case "deal.created":
      return "Deal created in the web app";
    case "deal.outcome":
      return `Outcome set to ${String(d.outcome ?? "")}`;
    case "deal.updated": {
      const fields = Array.isArray(d.fields) ? (d.fields as string[]).join(", ") : "";
      return fields ? `Details updated: ${fields}` : "Details updated";
    }
    case "checklist.started":
      return `Documents checklist: ${d.items} ${Number(d.items) === 1 ? "document" : "documents"} added`;
    case "client_update.published":
      return `Update ${d.version} published to the client${d.decline_shown ? ", after a call about a funder's decline" : ""}`;
    case "portal_access.given":
      return `Client portal access given to ${String(d.name ?? "")}`;
    case "portal_access.removed":
      return `Client portal access removed for ${String(d.name ?? "")}`;
    case "pack.sent":
      return `Verification pack sent (${d.files} ${Number(d.files) === 1 ? "file" : "files"})`;
    case "deal.placement_override":
      return `Lender Placement with documents outstanding (override): ${d.reason}`;
    case "summary.drafted":
      return "Transaction Summary drafted with Claude";
    case "summary.approved":
      return `Transaction Summary v${d.version} approved`;
    case "summary.sent":
      return `Transaction Summary v${d.version} sent${d.recipient ? ` to ${d.recipient}` : ""}`;
    case "fact_sheet_assessment.generated":
      return `Fact Sheet v${d.version} assessed`;
    case "memo.drafted":
      return `Credit memo drafted${d.recommendation ? `: ${String(d.recommendation).toLowerCase()}` : ""}`;
    case "assessment_runs.update":
      return "Credit memo approved";
    case "submissions.insert":
      return `Submission opened${d.status ? ` (${String(d.status)})` : ""}`;
    case "submissions.update":
      return d.status ? `Submission now ${String(d.status)}` : "Submission updated";
    case "mandates.insert":
      return `Mandate set up: ${String(d.name ?? "")}`.trim();
    case "mandates.update":
      return "Mandate terms updated";
    case "fees.insert":
      return `Fee line added: ${String(d.name ?? "")}`;
    case "fees.update": {
      const f = Array.isArray(d.fields) ? (d.fields as string[]) : [];
      if (f.includes("paid_on")) return `Fee marked paid: ${String(d.name ?? "")}`;
      if (f.includes("invoiced_on")) return `Fee invoiced: ${String(d.name ?? "")}`;
      return `Fee updated: ${String(d.name ?? "")}`;
    }
    case "documents.insert":
      return `Document added: ${String(d.name ?? "")}`;
    default:
      return humanise(action);
  }
}

/** 'fact_sheet.submitted' → 'Fact sheet submitted' */
function humanise(action: string): string {
  const words = action.replace(/[._]/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Context every write needs: who is acting and for which organisation. */
export async function getActor(): Promise<{ memberId: string; orgId: string } | null> {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data } = await supabase
    .from("members")
    .select("id, org_id")
    .eq("user_id", auth.user.id)
    .maybeSingle();
  return data ? { memberId: data.id, orgId: data.org_id } : null;
}

export async function getTeam(): Promise<TeamMember[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("members")
    .select("id, full_name")
    .eq("active", true)
    .order("full_name");
  return (data ?? []).map((m) => ({ id: m.id, fullName: m.full_name }));
}

export async function getClients(): Promise<ClientOption[]> {
  const supabase = await createClient();
  const { data } = await supabase.from("clients").select("id, legal_name").order("legal_name");
  return (data ?? []).map((c) => ({ id: c.id, legalName: c.legal_name }));
}

// ── Funders ─────────────────────────────────────────────────────────────────
export type Funder = {
  id: string;
  name: string;
  kind: string | null;
  instruments: string[];
  minAmount: number | null;
  maxAmount: number | null;
  minReadinessScore: number | null;
  testsHardest: string | null;
  requiredDocs: string[];
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  notes: string | null;
  active: boolean;
  // Matching rules (matching_retainer.sql); null until filled in
  route: "fast_track" | "structured" | null;
  minTradingMonths: number | null;
  minMonthlyTurnover: number | null;
  maxRdCount: number | null;
  statementMonths: number | null;
  securityRequired: boolean | null;
  turnaroundDays: number | null;
  criteriaConfirmed: boolean;
};

type FunderRow = {
  id: string;
  name: string;
  kind: string | null;
  instruments: string[] | null;
  min_amount: number | string | null;
  max_amount: number | string | null;
  min_readiness_score: number | null;
  tests_hardest: string | null;
  required_docs: string[] | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  notes: string | null;
  active: boolean;
  route?: "fast_track" | "structured" | null;
  min_trading_months?: number | null;
  min_monthly_turnover?: number | string | null;
  max_rd_count?: number | null;
  statement_months?: number | null;
  security_required?: boolean | null;
  turnaround_days?: number | null;
  criteria_confirmed?: boolean;
};

const num = (v: number | string | null) => (v === null || v === "" ? null : Number(v));

function toFunder(r: FunderRow): Funder {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    instruments: r.instruments ?? [],
    minAmount: num(r.min_amount),
    maxAmount: num(r.max_amount),
    minReadinessScore: r.min_readiness_score,
    testsHardest: r.tests_hardest,
    requiredDocs: r.required_docs ?? [],
    contactName: r.contact_name,
    contactEmail: r.contact_email,
    contactPhone: r.contact_phone,
    notes: r.notes,
    active: r.active,
    route: r.route ?? null,
    minTradingMonths: r.min_trading_months ?? null,
    minMonthlyTurnover: num(r.min_monthly_turnover ?? null),
    maxRdCount: r.max_rd_count ?? null,
    statementMonths: r.statement_months ?? null,
    securityRequired: r.security_required ?? null,
    turnaroundDays: r.turnaround_days ?? null,
    criteriaConfirmed: Boolean(r.criteria_confirmed),
  };
}

const FUNDER_BASE_COLS =
  "id, name, kind, instruments, min_amount, max_amount, min_readiness_score, tests_hardest, required_docs, contact_name, contact_email, contact_phone, notes, active";
const FUNDER_COLS = `${FUNDER_BASE_COLS}, route, min_trading_months, min_monthly_turnover, max_rd_count, statement_months, security_required, turnaround_days, criteria_confirmed`;

export async function getFunders(includeInactive = false): Promise<Funder[]> {
  const supabase = await createClient();
  const run = (cols: string) => {
    let q = supabase.from("funders").select(cols).order("name");
    if (!includeInactive) q = q.eq("active", true);
    return q;
  };
  let { data, error } = await run(FUNDER_COLS);
  if (error) ({ data, error } = await run(FUNDER_BASE_COLS)); // matching_retainer.sql not run yet
  if (error) throw new Error(`Could not load funders: ${error.message}`);
  return (data as unknown as FunderRow[]).map(toFunder);
}

export async function getFunder(id: string): Promise<Funder | null> {
  const supabase = await createClient();
  const first = await supabase.from("funders").select(FUNDER_COLS).eq("id", id).maybeSingle();
  let data: unknown = first.data;
  if (first.error) data = (await supabase.from("funders").select(FUNDER_BASE_COLS).eq("id", id).maybeSingle()).data;
  return data ? toFunder(data as unknown as FunderRow) : null;
}

/** Deal counts per funder: placed deals and open submissions. */
export async function getFunderActivity(): Promise<Record<string, { deals: number; submissions: number; approved: number }>> {
  const supabase = await createClient();
  const [{ data: deals }, { data: subs }] = await Promise.all([
    supabase.from("deals").select("funder_id").not("funder_id", "is", null),
    supabase.from("submissions").select("funder_id, status"),
  ]);
  const out: Record<string, { deals: number; submissions: number; approved: number }> = {};
  const get = (id: string) => (out[id] ??= { deals: 0, submissions: 0, approved: 0 });
  for (const d of deals ?? []) get(d.funder_id as string).deals += 1;
  for (const s of subs ?? []) {
    const a = get(s.funder_id as string);
    a.submissions += 1;
    if (s.status === "Approved") a.approved += 1;
  }
  return out;
}

// ── Fee structures, mandates, fees, submissions ─────────────────────────────
export type FeeStructure = {
  id: string;
  code: string;
  name: string;
  feeType: "pct" | "fixed";
  pct: number;
  fixedAmount: number;
  minFee: number;
  capFee: number | null;
  commitmentFee: number;
  basis: string | null;
  milestones: Milestone[];
  feeProtection: boolean;
};

export async function getFeeStructures(): Promise<FeeStructure[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("fee_structures")
    .select("id, code, name, fee_type, pct, fixed_amount, min_fee, cap_fee, commitment_fee, basis, milestones, fee_protection")
    .eq("active", true)
    .order("sort");
  return (data ?? []).map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    feeType: r.fee_type,
    pct: Number(r.pct),
    fixedAmount: Number(r.fixed_amount),
    minFee: Number(r.min_fee),
    capFee: num(r.cap_fee),
    commitmentFee: Number(r.commitment_fee),
    basis: r.basis,
    milestones: (r.milestones ?? []) as Milestone[],
    feeProtection: r.fee_protection,
  }));
}

export type Mandate = {
  id: string;
  structureName: string;
  feeType: "pct" | "fixed";
  pct: number;
  fixedAmount: number;
  minFee: number;
  capFee: number | null;
  commitmentFee: number;
  basisAmount: number | null;
  feeProtection: boolean;
  letterRef: string | null;
  signedOn: string | null;
  exclusivityMonths: number;
  tailMonths: number;
  terminatedOn: string | null;
};

export type FeeLine = {
  id: string;
  kind: string;
  description: string;
  amount: number;
  invoiceRef: string | null;
  invoicedOn: string | null;
  paidOn: string | null;
};

export type Submission = {
  id: string;
  funderId: string;
  funder: string;
  status: SubmissionStatus;
  submittedOn: string | null;
  decisionOn: string | null;
  amountOffered: number | null;
  rate: string | null;
  termMonths: number | null;
  accepted: boolean;
  notes: string | null;
};

export async function getCommercials(dealId: string): Promise<{
  mandate: Mandate | null;
  fees: FeeLine[];
  submissions: Submission[];
}> {
  const supabase = await createClient();
  const [m, f, s] = await Promise.all([
    supabase
      .from("mandates")
      .select("id, structure_name, fee_type, pct, fixed_amount, min_fee, cap_fee, commitment_fee, basis_amount, fee_protection, letter_ref, signed_on, exclusivity_months, tail_months, terminated_on")
      .eq("deal_id", dealId)
      .maybeSingle(),
    supabase
      .from("fees")
      .select("id, kind, description, amount, invoice_ref, invoiced_on, paid_on, sort")
      .eq("deal_id", dealId)
      .not("kind", "in", "(retainer,overage)") // retainer lines live on the retainer card
      .order("sort"),
    supabase
      .from("submissions")
      .select("id, funder_id, status, submitted_on, decision_on, amount_offered, rate, term_months, accepted, notes, created_at, funders(name)")
      .eq("deal_id", dealId)
      .order("created_at"),
  ]);

  const r = m.data;
  const mandate: Mandate | null = r
    ? {
        id: r.id,
        structureName: r.structure_name,
        feeType: r.fee_type,
        pct: Number(r.pct),
        fixedAmount: Number(r.fixed_amount),
        minFee: Number(r.min_fee),
        capFee: num(r.cap_fee),
        commitmentFee: Number(r.commitment_fee),
        basisAmount: num(r.basis_amount),
        feeProtection: r.fee_protection,
        letterRef: r.letter_ref,
        signedOn: r.signed_on,
        exclusivityMonths: r.exclusivity_months,
        tailMonths: r.tail_months,
        terminatedOn: r.terminated_on,
      }
    : null;

  const fees: FeeLine[] = (f.data ?? []).map((x) => ({
    id: x.id,
    kind: x.kind,
    description: x.description,
    amount: Number(x.amount),
    invoiceRef: x.invoice_ref,
    invoicedOn: x.invoiced_on,
    paidOn: x.paid_on,
  }));

  const submissions: Submission[] = (s.data ?? []).map((x) => {
    const fu = Array.isArray(x.funders) ? x.funders[0] : x.funders;
    return {
      id: x.id,
      funderId: x.funder_id,
      funder: (fu as { name?: string } | null)?.name ?? "Funder",
      status: x.status,
      submittedOn: x.submitted_on,
      decisionOn: x.decision_on,
      amountOffered: num(x.amount_offered),
      rate: x.rate,
      termMonths: x.term_months,
      accepted: x.accepted,
      notes: x.notes,
    };
  });

  return { mandate, fees, submissions };
}

export type FeeAlert = {
  dealId: string;
  dealRef: string;
  client: string;
  kind: "not_invoiced" | "overdue" | "exclusivity_ending" | "in_tail";
  message: string;
  since: string | null;
  amount: number | null;
};

export async function getFeeWatch(): Promise<FeeAlert[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("v_fee_watch")
    .select("deal_id, deal_ref, client, kind, message, since, amount");
  if (error) return []; // phase1.sql not run yet
  const order = { overdue: 0, not_invoiced: 1, exclusivity_ending: 2, in_tail: 3 } as const;
  return (data ?? [])
    .map((a) => ({
      dealId: a.deal_id,
      dealRef: a.deal_ref,
      client: a.client,
      kind: a.kind as FeeAlert["kind"],
      message: a.message,
      since: a.since,
      amount: num(a.amount),
    }))
    .sort((a, b) => order[a.kind] - order[b.kind]);
}

// ── Funding readiness ───────────────────────────────────────────────────────
export type ReadinessRecord = {
  answers: Record<string, Answer>;
  notes: Record<string, string>;
  score: number | null;
  updatedAt: string;
  assessedBy: string | null;
};

/** The org's readiness rubric and, if there is one, this deal's assessment. */
export async function getReadiness(dealId: string): Promise<{
  config: ReadinessConfig | null;
  record: ReadinessRecord | null;
}> {
  const supabase = await createClient();
  const [cfg, rec] = await Promise.all([
    supabase.from("readiness_config").select("config").maybeSingle(),
    supabase
      .from("readiness_assessments")
      .select("answers, notes, score, updated_at, members:assessed_by(full_name)")
      .eq("deal_id", dealId)
      .maybeSingle(),
  ]);
  const r = rec.data;
  const who = r ? (Array.isArray(r.members) ? r.members[0] : r.members) : null;
  return {
    config: (cfg.data?.config as ReadinessConfig | undefined) ?? null,
    record: r
      ? {
          answers: (r.answers ?? {}) as Record<string, Answer>,
          notes: (r.notes ?? {}) as Record<string, string>,
          score: r.score,
          updatedAt: r.updated_at,
          assessedBy: (who as { full_name?: string } | null)?.full_name ?? null,
        }
      : null,
  };
}

/** deal id → readiness score, for the pipeline cards. Empty if phase4.sql isn't run yet. */
export async function getReadinessScores(): Promise<Record<string, { score: number | null; provisional: boolean }>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("readiness_assessments")
    .select("deal_id, score, answered, total_criteria");
  if (error) return {};
  return Object.fromEntries(
    (data ?? []).map((r) => [r.deal_id, { score: r.score, provisional: r.answered < r.total_criteria }]),
  );
}

// ── Credit memos ────────────────────────────────────────────────────────────
export type MemoRun = {
  id: string;
  createdAt: string;
  model: string;
  recommendation: string | null;
  rating: string | null;
  outputMd: string;
  truncated: boolean;
  createdBy: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
};

export async function getMemoRuns(dealId: string): Promise<MemoRun[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("assessment_runs")
    .select("id, created_at, model, recommendation, rating, output_md, truncated, approved_at, creator:created_by(full_name), approver:approved_by(full_name)")
    .eq("deal_id", dealId)
    .eq("run_type", "credit_memo")
    .order("created_at", { ascending: false });
  if (error) return [];
  const name = (m: unknown) => {
    const one = Array.isArray(m) ? m[0] : m;
    return (one as { full_name?: string } | null)?.full_name ?? null;
  };
  return (data ?? []).map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    model: r.model,
    recommendation: r.recommendation,
    rating: r.rating,
    outputMd: r.output_md ?? "",
    truncated: r.truncated,
    createdBy: name(r.creator),
    approvedBy: name(r.approver),
    approvedAt: r.approved_at,
  }));
}

// ── Fact Sheet ──────────────────────────────────────────────────────────────
export type DealDocument = {
  id: string;
  docType: string;
  fileName: string;
  uploadedAt: string;
  read: boolean;
};

export type FactSheetRun = {
  id: string;
  createdAt: string;
  createdBy: string | null;
  outputMd: string;
  truncated: boolean;
  version: number | null;
  flags: { severity: string; message: string }[];
};

export type FactSheetWorkspace = {
  dealId: string;
  orgId: string;
  dealRef: string;
  client: string;
  form: import("@/lib/fact-sheet").FactSheetForm;
  status: "draft" | "submitted" | "none";
  version: number | null;
  savedAt: string | null;
  documents: DealDocument[];
  run: FactSheetRun | null;
};

export async function getFactSheetWorkspace(dealId: string): Promise<FactSheetWorkspace | null> {
  const { formFromPayload, LEGAL_ENTITIES, BEE_LEVELS } = await import("@/lib/fact-sheet");
  const supabase = await createClient();
  const { data: deal } = await supabase
    .from("v_pipeline")
    .select("id, org_id, deal_ref, client, client_id, funding_required")
    .eq("id", dealId)
    .maybeSingle();
  if (!deal) return null;

  const [client, sheet, docs, run] = await Promise.all([
    supabase.from("clients").select("legal_name, legal_entity, bee_level, date_established").eq("id", deal.client_id).maybeSingle(),
    supabase
      .from("fact_sheets")
      .select("id, version, status, payload, created_at, updated_at")
      .eq("deal_id", dealId)
      .order("version", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("documents")
      .select("id, doc_type, file_name, uploaded_at, extraction")
      .eq("deal_id", dealId)
      .order("uploaded_at", { ascending: false }),
    supabase
      .from("assessment_runs")
      .select("id, created_at, output_md, truncated, creator:created_by(full_name), fact_sheet:fact_sheet_id(version)")
      .eq("deal_id", dealId)
      .eq("run_type", "fact_sheet_assessment")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const c = client.data;
  const seed = {
    businessName: c?.legal_name ?? deal.client,
    totalFundingRequired: Number(deal.funding_required ?? 0) || null,
    dateEstablished: c?.date_established ?? "",
    ...((LEGAL_ENTITIES as readonly string[]).includes(c?.legal_entity ?? "") ? { legalEntity: c!.legal_entity } : {}),
    ...((BEE_LEVELS as readonly string[]).includes(c?.bee_level ?? "") ? { beeStatus: c!.bee_level } : {}),
  };

  const flags = run.data
    ? ((await supabase.from("risk_flags").select("severity, message").eq("run_id", run.data.id).order("id")).data ?? [])
    : [];
  const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as Record<string, unknown> | null;

  return {
    dealId,
    orgId: deal.org_id,
    dealRef: deal.deal_ref,
    client: deal.client,
    form: formFromPayload(sheet.data?.payload, seed),
    status: (sheet.data?.status === "draft" ? "draft" : sheet.data ? "submitted" : "none"),
    version: sheet.data?.version ?? null,
    savedAt: sheet.data ? (sheet.data.updated_at ?? sheet.data.created_at) : null,
    documents: (docs.data ?? []).map((d) => ({
      id: d.id,
      docType: d.doc_type,
      fileName: d.file_name,
      uploadedAt: d.uploaded_at,
      read: d.extraction !== null,
    })),
    run: run.data
      ? {
          id: run.data.id,
          createdAt: run.data.created_at,
          createdBy: (one(run.data.creator)?.full_name as string | undefined) ?? null,
          outputMd: run.data.output_md ?? "",
          truncated: run.data.truncated,
          version: (one(run.data.fact_sheet)?.version as number | undefined) ?? null,
          flags,
        }
      : null,
  };
}

// ── Transaction Summaries ──────────────────────────────────────────────────
export type SummaryVersion = {
  id: string;
  version: number;
  status: "draft" | "approved" | "sent";
  audience: "lender" | "investor";
  recipient: string | null;
  doc: unknown;
  updatedAt: string;
  createdBy: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  sentAt: string | null;
  submissionId: string | null;
};

export type SummaryWorkspace = {
  ready: boolean;                  // false until transaction_summary.sql has been run
  dealId: string;
  orgId: string;
  dealRef: string;
  client: string;
  fundingRequired: number | null;
  me: { id: string; name: string; canApprove: boolean; role: string };
  prime: { rate: number; note: string | null; updatedAt: string | null };
  versions: SummaryVersion[];
  funders: { id: string; name: string }[];
  periods: import("@/lib/summary").PeriodRow[];
  documents: DealDocument[];
};

export async function getSummaryWorkspace(dealId: string): Promise<SummaryWorkspace | null> {
  const { member } = await getMember();
  if (!member) return null;
  const supabase = await createClient();
  const { data: deal } = await supabase
    .from("v_pipeline")
    .select("id, org_id, deal_ref, client, funding_required")
    .eq("id", dealId)
    .maybeSingle();
  if (!deal) return null;

  const [versions, prime, approver, funders, periods, docs] = await Promise.all([
    supabase
      .from("transaction_summaries")
      .select("id, version, status, audience, recipient, doc, updated_at, approved_at, sent_at, submission_id, creator:created_by(full_name), approver:approved_by(full_name)")
      .eq("deal_id", dealId)
      .order("version", { ascending: false }),
    supabase.from("org_settings").select("prime_rate, prime_note, updated_at").maybeSingle(),
    supabase.from("members").select("can_approve").eq("id", member.id).maybeSingle(),
    supabase.from("funders").select("id, name").eq("active", true).order("name"),
    supabase
      .from("financial_periods")
      .select("period_label, period_type, months_covered, period_end, revenue, gross_profit, ebitda, net_profit, total_debt, equity")
      .eq("deal_id", dealId)
      .order("period_end", { ascending: true, nullsFirst: true }),
    supabase
      .from("documents")
      .select("id, doc_type, file_name, uploaded_at, extraction")
      .eq("deal_id", dealId)
      .order("uploaded_at", { ascending: false }),
  ]);
  const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as { full_name?: string } | null;

  return {
    ready: !versions.error && !prime.error,
    dealId,
    orgId: deal.org_id,
    dealRef: deal.deal_ref,
    client: deal.client,
    fundingRequired: deal.funding_required === null ? null : Number(deal.funding_required),
    me: { id: member.id, name: member.fullName, role: member.role, canApprove: Boolean(approver.data?.can_approve) },
    prime: {
      rate: prime.data ? Number(prime.data.prime_rate) : 10.75,
      note: prime.data?.prime_note ?? null,
      updatedAt: prime.data?.updated_at ?? null,
    },
    versions: (versions.data ?? []).map((v) => ({
      id: v.id,
      version: v.version,
      status: v.status,
      audience: v.audience,
      recipient: v.recipient,
      doc: v.doc,
      updatedAt: v.updated_at,
      createdBy: one(v.creator)?.full_name ?? null,
      approvedBy: one(v.approver)?.full_name ?? null,
      approvedAt: v.approved_at,
      sentAt: v.sent_at,
      submissionId: v.submission_id,
    })),
    funders: funders.data ?? [],
    periods: (periods.data ?? []).map((p) => ({ ...p, total_assets: null })),
    documents: (docs.data ?? []).map((d) => ({
      id: d.id,
      docType: d.doc_type,
      fileName: d.file_name,
      uploadedAt: d.uploaded_at,
      read: d.extraction !== null,
    })),
  };
}

// ── Dashboard ──────────────────────────────────────────────────────────────
export type DashboardSource = {
  ready: boolean;              // false until dashboard.sql has been run
  data: import("@/lib/dashboard").DashData;
  leads: { id: string; name: string }[];
  products: string[];
};

export async function getDashboardSource(): Promise<DashboardSource> {
  const supabase = await createClient();
  const [pipe, closed, fees, mandates, subs, alerts, ready, settings, members] = await Promise.all([
    supabase
      .from("v_pipeline")
      .select("id, deal_ref, deal_name, client, product, funder, funding_required, stage, outcome, owner_id, owner, stage_entered_at, created_at"),
    supabase.from("deals").select("id, closed_on"),
    supabase.from("fees").select("deal_id, amount, invoiced_on, paid_on, kind"),
    supabase.from("mandates").select("deal_id, terminated_on"),
    supabase.from("submissions").select("deal_id, status, submitted_on, decision_on, amount_offered, accepted, funders(name)"),
    supabase.from("v_fee_watch").select("deal_id, kind, message, since, amount"),
    supabase.from("readiness_assessments").select("deal_id, score"),
    supabase.from("org_settings").select("stage_odds").maybeSingle(),
    supabase.from("members").select("id, full_name").eq("active", true).order("full_name"),
  ]);

  // Retainers (matching_retainer.sql) and documents (checklist.sql); none until they have been run
  const [rets, times, retFees, docItems] = await Promise.all([
    supabase.from("retainers").select("id, deal_id, status, hours_per_month, hourly_rate, admin_pct, min_term_months, rollover_months, overage_cap_hours, success_credit_pct, start_on, end_on").eq("status", "active"),
    supabase.from("time_entries").select("deal_id, worked_on, hours, billable"),
    supabase.from("fees").select("deal_id, kind, period_month").in("kind", ["retainer", "overage"]),
    supabase.from("doc_checklist_items").select("deal_id, label, period_label, status, requested_on, required"),
  ]);
  const retainers = rets.error
    ? []
    : (rets.data ?? []).map((r) => ({
        dealId: r.deal_id as string,
        retainer: {
          id: r.id,
          status: r.status,
          hoursPerMonth: Number(r.hours_per_month),
          hourlyRate: Number(r.hourly_rate),
          adminPct: Number(r.admin_pct),
          minTermMonths: r.min_term_months,
          rolloverMonths: r.rollover_months,
          overageCapHours: r.overage_cap_hours === null ? null : Number(r.overage_cap_hours),
          successCreditPct: Number(r.success_credit_pct),
          startOn: r.start_on,
          endOn: r.end_on,
          notes: null,
        },
        lines: (retFees.data ?? [])
          .filter((x) => x.deal_id === r.deal_id)
          .map((x) => ({ kind: x.kind as "retainer" | "overage", periodMonth: x.period_month as string | null })),
        entries: (times.data ?? [])
          .filter((t) => t.deal_id === r.deal_id)
          .map((t, i) => ({ id: String(i), workedOn: t.worked_on, hours: Number(t.hours), billable: t.billable, description: "", gapCode: null, member: null })),
      }));

  const closedOn = new Map((closed.data ?? []).map((r) => [r.id as string, (r as { closed_on?: string | null }).closed_on ?? null]));
  const mandated = new Set((mandates.data ?? []).filter((m) => !m.terminated_on).map((m) => m.deal_id as string));
  const score = new Map((ready.data ?? []).map((r) => [r.deal_id as string, r.score === null ? null : Number(r.score)]));
  const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as { name?: string } | null;

  const deals = (pipe.data ?? []).map((d) => ({
    id: d.id,
    ref: d.deal_ref,
    name: d.deal_name,
    client: d.client,
    product: d.product,
    amount: num(d.funding_required) ?? 0,
    stage: d.stage,
    outcome: d.outcome,
    ownerId: d.owner_id,
    owner: d.owner,
    funder: d.funder,
    createdAt: d.created_at,
    stageEnteredAt: d.stage_entered_at,
    closedOn: closedOn.get(d.id) ?? null,
    readiness: score.get(d.id) ?? null,
    hasMandate: mandated.has(d.id),
  }));

  return {
    ready: !closed.error && !settings.error,
    data: {
      deals,
      fees: (fees.data ?? []).map((x) => ({ dealId: x.deal_id, amount: num(x.amount) ?? 0, invoicedOn: x.invoiced_on, paidOn: x.paid_on, kind: x.kind as string })),
      retainers,
      docs: docItems.error
        ? []
        : (docItems.data ?? []).map((x) => ({
            dealId: x.deal_id as string,
            label: x.period_label ? `${x.label} (${x.period_label})` : (x.label as string),
            status: x.status as string,
            requestedOn: x.requested_on as string | null,
            required: Boolean(x.required),
          })),
      submissions: (subs.data ?? []).map((s) => ({
        dealId: s.deal_id,
        funder: one(s.funders)?.name ?? "Unknown funder",
        status: s.status,
        submittedOn: s.submitted_on,
        decisionOn: s.decision_on,
        amountOffered: num(s.amount_offered),
        accepted: Boolean(s.accepted),
      })),
      alerts: (alerts.data ?? []).map((a) => ({ dealId: a.deal_id, kind: a.kind, message: a.message, since: a.since, amount: num(a.amount) })),
      odds: (settings.data?.stage_odds as Record<string, number> | undefined) ?? {},
    },
    leads: (members.data ?? []).map((m) => ({ id: m.id, name: m.full_name })),
    products: [...new Set(deals.map((d) => d.product).filter((p): p is string => Boolean(p)))].sort(),
  };
}


// ── Funder matching facts ──────────────────────────────────────────────────
/** What the Deal Suite knows about a deal for matching: Fact Sheet, documents, readiness. */
export async function getMatchFacts(
  dealId: string,
  base: { product: string | null; amount: number; score: number | null; answers: Record<string, string> },
  checklist: import("@/lib/checklist").ChecklistItem[] = [],
) {
  type DocCode = import("@/lib/match").DocCode;
  const supabase = await createClient();
  const [sheet, docs, periods] = await Promise.all([
    supabase.from("fact_sheets").select("payload").eq("deal_id", dealId).order("version", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("documents").select("doc_type, file_name").eq("deal_id", dealId),
    supabase.from("financial_periods").select("period_type").eq("deal_id", dealId),
  ]);
  const p = (sheet.data?.payload ?? {}) as Record<string, unknown>;
  const form = (p._form ?? {}) as Record<string, unknown>;
  const bank = (p.bank_statements ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));
  const years = n(form.yearsInBusiness ?? p.years_in_business);
  const credits = n(form.avgMonthlyCredits ?? bank.avg_monthly_credits);
  const rds = form.rdCount ?? bank.rd_count;
  const months = n(form.monthsBankStmts ?? bank.months_reviewed);

  const types = new Set((docs.data ?? []).map((d) => d.doc_type as string));
  const names = (docs.data ?? []).map((d) => String(d.file_name).toLowerCase());
  const ptypes = new Set((periods.data ?? []).map((r) => r.period_type as string));
  const a = base.answers;
  const fromAnswer = (id: string): "yes" | "no" | "unknown" => (a[id] === "pass" ? "yes" : a[id] === "fail" ? "no" : "unknown");
  const named = (re: RegExp) => names.some((x) => re.test(x));

  const docsEv: Record<DocCode, "yes" | "no" | "unknown"> = {
    bank_statements: types.has("BANK_STATEMENT") || (months ?? 0) > 0 ? "yes" : "no",
    afs: types.has("AFS") || ptypes.has("AFS") || a["1.1"] === "pass" ? "yes" : "no",
    mgmt_accounts: types.has("MGMT_ACCOUNTS") || ptypes.has("MGMT") || a["1.3"] === "pass" ? "yes" : "no",
    projections: named(/projection|forecast|cash ?flow/) ? "yes" : "unknown",
    security: fromAnswer("4.3"),
    valuation: named(/valuation/) ? "yes" : "unknown",
    tax_clearance: named(/tax|sars|tcs/) ? "yes" : fromAnswer("5.1"),
    bbbee: named(/bbbee|b-bbee|bee cert|affidavit/) ? "yes" : fromAnswer("5.4"),
    rental_schedule: named(/rent|lease schedule/) ? "yes" : "unknown",
  };

  // The documents checklist is the record of what's in: it overrides the guesses above
  for (const code of Object.keys(docsEv) as DocCode[]) {
    const lines = checklist.filter((i) => i.docCode === code && i.required);
    if (!lines.length) continue;
    const allIn = lines.every((i) => i.status === "received" || i.status === "checked" || i.status === "na");
    docsEv[code] = allIn ? "yes" : "no";
  }

  return {
    product: base.product,
    amount: base.amount,
    score: base.score,
    tradingMonths: years === null || years === 0 ? null : years * 12,
    avgMonthlyCredits: credits === null || credits === 0 ? null : credits,
    rdCount: rds === null || rds === undefined || rds === "" ? null : Number(rds),
    statementMonths: months,
    docs: docsEv,
  };
}


// ── Readiness retainer ─────────────────────────────────────────────────────
export type RetainerData = {
  ready: boolean; // false until matching_retainer.sql has been run
  retainer: import("@/lib/retainer").Retainer | null;
  entries: import("@/lib/retainer").TimeEntry[];
  fees: (import("@/lib/retainer").RetainerFee & { invoiceRef: string | null })[];
};

export async function getRetainer(dealId: string): Promise<RetainerData> {
  const supabase = await createClient();
  const r = await supabase
    .from("retainers")
    .select("id, status, hours_per_month, hourly_rate, admin_pct, min_term_months, rollover_months, overage_cap_hours, success_credit_pct, start_on, end_on, notes, created_at")
    .eq("deal_id", dealId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (r.error) return { ready: false, retainer: null, entries: [], fees: [] };
  const row = r.data;
  const [entries, fees] = await Promise.all([
    supabase
      .from("time_entries")
      .select("id, worked_on, hours, description, gap_code, billable, member:member_id(full_name)")
      .eq("deal_id", dealId)
      .order("worked_on", { ascending: false })
      .order("created_at", { ascending: false }),
    supabase
      .from("fees")
      .select("id, kind, period_month, amount, description, invoice_ref, invoiced_on, paid_on")
      .eq("deal_id", dealId)
      .in("kind", ["retainer", "overage"])
      .order("period_month"),
  ]);
  const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as { full_name?: string } | null;
  return {
    ready: true,
    retainer: row
      ? {
          id: row.id,
          status: row.status,
          hoursPerMonth: Number(row.hours_per_month),
          hourlyRate: Number(row.hourly_rate),
          adminPct: Number(row.admin_pct),
          minTermMonths: row.min_term_months,
          rolloverMonths: row.rollover_months,
          overageCapHours: row.overage_cap_hours === null ? null : Number(row.overage_cap_hours),
          successCreditPct: Number(row.success_credit_pct),
          startOn: row.start_on,
          endOn: row.end_on,
          notes: row.notes,
        }
      : null,
    entries: (entries.data ?? []).map((e) => ({
      id: e.id,
      workedOn: e.worked_on,
      hours: Number(e.hours),
      description: e.description,
      gapCode: e.gap_code,
      billable: e.billable,
      member: one(e.member)?.full_name ?? null,
    })),
    fees: (fees.data ?? []).map((f) => ({
      id: f.id,
      kind: f.kind,
      periodMonth: f.period_month,
      amount: Number(f.amount),
      description: f.description,
      invoiceRef: f.invoice_ref,
      invoicedOn: f.invoiced_on,
      paidOn: f.paid_on,
    })),
  };
}

// ── Documents checklist ────────────────────────────────────────────────────
export type ChecklistData = {
  ready: boolean; // false until checklist.sql has been run
  items: import("@/lib/checklist").ChecklistItem[];
  documents: (DealDocument & { storagePath: string })[];
  checkers: Record<string, string>; // member id → name
};

export async function getChecklist(dealId: string): Promise<ChecklistData> {
  const supabase = await createClient();
  const [items, docs, members] = await Promise.all([
    supabase
      .from("doc_checklist_items")
      .select("id, template_code, product_group, label, hint, period_label, months_required, months_received, doc_code, doc_type, required, sort, status, requested_on, received_on, checked_by, checked_at, na_reason, note, document_ids")
      .eq("deal_id", dealId)
      .order("sort")
      .order("created_at"),
    supabase.from("documents").select("id, doc_type, file_name, uploaded_at, extraction, storage_path").eq("deal_id", dealId).order("uploaded_at", { ascending: false }),
    supabase.from("members").select("id, full_name"),
  ]);
  if (items.error) return { ready: false, items: [], documents: [], checkers: {} };
  return {
    ready: true,
    items: (items.data ?? []).map((i) => ({
      id: i.id,
      templateCode: i.template_code,
      group: i.product_group,
      label: i.label,
      hint: i.hint,
      periodLabel: i.period_label,
      monthsRequired: i.months_required,
      monthsReceived: i.months_received ?? [],
      docCode: i.doc_code,
      docType: i.doc_type,
      required: i.required,
      status: i.status,
      requestedOn: i.requested_on,
      receivedOn: i.received_on,
      checkedBy: i.checked_by,
      checkedAt: i.checked_at,
      naReason: i.na_reason,
      note: i.note,
      documentIds: i.document_ids ?? [],
    })),
    documents: (docs.data ?? []).map((d) => ({
      id: d.id,
      docType: d.doc_type,
      fileName: d.file_name,
      uploadedAt: d.uploaded_at,
      read: d.extraction !== null,
      storagePath: d.storage_path,
    })),
    checkers: Object.fromEntries((members.data ?? []).map((m) => [m.id, m.full_name])),
  };
}

/** Whether the signed-in member can approve (Jaques, Zach, Shaun). False until transaction_summary.sql has run. */
export async function getCanApprove(): Promise<boolean> {
  const { member } = await getMember();
  if (!member) return false;
  const supabase = await createClient();
  const { data, error } = await supabase.from("members").select("can_approve").eq("id", member.id).maybeSingle();
  return !error && Boolean(data?.can_approve);
}

// ── Client portal ───────────────────────────────────────────────────────────
export type ClientPortalData = {
  ready: boolean;
  updates: PublishedUpdate[];
  contacts: PortalContact[];
  history: { toStage: string; on: string }[];
};

export async function getClientPortal(dealId: string): Promise<ClientPortalData> {
  const supabase = await createClient();
  // Match people to logins created since the last look
  const { error: linkError } = await supabase.rpc("link_portal_logins", { p_deal: dealId });
  if (linkError) return { ready: false, updates: [], contacts: [], history: [] };

  const [updates, access, views, history] = await Promise.all([
    supabase
      .from("client_updates")
      .select("version, title, stage, stage_dates, holder, holder_since, client_due, documents, docs_received, docs_total, message, decline_shown, published_at, members:published_by(full_name)")
      .eq("deal_id", dealId)
      .order("version", { ascending: false }),
    supabase
      .from("portal_access")
      .select("id, full_name, email, user_id")
      .eq("deal_id", dealId)
      .is("revoked_at", null)
      .order("created_at"),
    supabase.from("portal_views").select("access_id, viewed_at").eq("deal_id", dealId).order("viewed_at", { ascending: false }),
    supabase.from("deal_stage_history").select("to_stage, changed_at").eq("deal_id", dealId),
  ]);
  const failed = updates.error ?? access.error ?? views.error ?? history.error;
  if (failed) throw new Error(`Could not load the client view: ${failed.message}`);

  const saDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" });
  const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as { full_name?: string } | null;
  return {
    ready: true,
    updates: (updates.data ?? []).map((u) => ({
      version: u.version,
      title: u.title,
      stage: u.stage,
      stageDates: u.stage_dates ?? {},
      holder: u.holder,
      holderSince: u.holder_since,
      clientDue: u.client_due,
      documents: u.documents ?? [],
      docsReceived: u.docs_received,
      docsTotal: u.docs_total,
      message: u.message,
      declineShown: u.decline_shown,
      publishedAt: u.published_at,
      publishedBy: one(u.members)?.full_name ?? null,
    })),
    contacts: (access.data ?? []).map((a) => ({
      id: a.id,
      fullName: a.full_name,
      email: a.email,
      linked: a.user_id !== null,
      lastSeen: (views.data ?? []).find((v) => v.access_id === a.id)?.viewed_at ?? null,
    })),
    history: (history.data ?? []).map((h) => ({ toStage: h.to_stage, on: saDate.format(new Date(h.changed_at)) })),
  };
}
