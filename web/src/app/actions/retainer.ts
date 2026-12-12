"use server";

import { revalidatePath } from "next/cache";
import { getActor, getMember } from "@/lib/data";
import { ledger, monthLabel, type Retainer, type RetainerFee, type TimeEntry } from "@/lib/retainer";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "./deals";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
const done = (dealId: string, ok: string): FormState => {
  revalidatePath(`/deals/${dealId}`);
  revalidatePath("/dashboard");
  return { error: null, ok };
};
const fail = (error: string): FormState => ({ error, ok: null });

async function editor() {
  const { member } = await getMember();
  if (!member) return "Your session has ended. Sign in again.";
  if (member.role === "viewer") return "Viewers can't change retainers.";
  return null;
}

function numberIn(f: FormData, k: string, min: number, max: number, allowBlank = false): number | null | "bad" {
  const raw = text(f, k).replace(/[\s,R%]/gi, "");
  if (!raw) return allowBlank ? null : "bad";
  const v = Number(raw);
  return Number.isFinite(v) && v >= min && v <= max ? v : "bad";
}

/** Proposes a retainer, or edits one that is still a proposal. */
export async function saveRetainer(_prev: FormState, f: FormData): Promise<FormState> {
  const no = await editor();
  if (no) return fail(no);
  const actor = await getActor();
  if (!actor) return fail("Your session has ended. Sign in again.");

  const dealId = text(f, "dealId");
  const id = text(f, "id");
  const hours = numberIn(f, "hoursPerMonth", 1, 400);
  const rate = numberIn(f, "hourlyRate", 1, 100000);
  const admin = numberIn(f, "adminPct", 0, 100);
  const term = numberIn(f, "minTermMonths", 1, 36);
  const rollover = numberIn(f, "rolloverMonths", 0, 3);
  const cap = numberIn(f, "overageCapHours", 0, 400, true);
  const credit = numberIn(f, "successCreditPct", 0, 100);
  if ([hours, rate, admin, term, rollover, cap, credit].includes("bad")) {
    return fail("Check the figures: hours, rate, admin %, term, rollover and credit % must all be numbers in range.");
  }
  const row = {
    hours_per_month: hours,
    hourly_rate: rate,
    admin_pct: (admin as number) / 100,
    min_term_months: Math.round(term as number),
    rollover_months: Math.round(rollover as number),
    overage_cap_hours: cap,
    success_credit_pct: credit,
    notes: text(f, "notes") || null,
  };

  const supabase = await createClient();
  if (id) {
    const { error } = await supabase.from("retainers").update(row).eq("id", id).eq("status", "proposed");
    if (error) return fail(`Couldn't save: ${error.message}`);
    return done(dealId, "Retainer updated.");
  }
  const { error } = await supabase.from("retainers").insert({ ...row, org_id: actor.orgId, deal_id: dealId });
  if (error) {
    return fail(error.message.includes("retainers_one_open") ? "This deal already has an open retainer." : `Couldn't save: ${error.message}`);
  }
  return done(dealId, "Retainer proposed. Mark it signed once the client accepts.");
}

export async function activateRetainer(_prev: FormState, f: FormData): Promise<FormState> {
  const no = await editor();
  if (no) return fail(no);
  const dealId = text(f, "dealId");
  const startOn = text(f, "startOn");
  if (!isDate(startOn)) return fail("Choose the start date.");
  const supabase = await createClient();
  const { error } = await supabase
    .from("retainers")
    .update({ status: "active", start_on: startOn })
    .eq("id", text(f, "id"))
    .eq("status", "proposed");
  if (error) return fail(`Couldn't activate: ${error.message}`);
  return done(dealId, "Retainer active. Log time against it below.");
}

export async function endRetainer(_prev: FormState, f: FormData): Promise<FormState> {
  const no = await editor();
  if (no) return fail(no);
  const dealId = text(f, "dealId");
  const endOn = text(f, "endOn") || new Date().toISOString().slice(0, 10);
  if (!isDate(endOn)) return fail("Use a valid end date.");
  const supabase = await createClient();
  const { error } = await supabase.from("retainers").update({ status: "ended", end_on: endOn }).eq("id", text(f, "id"));
  if (error) return fail(`Couldn't end it: ${error.message}`);
  return done(dealId, "Retainer ended.");
}

export async function logTime(_prev: FormState, f: FormData): Promise<FormState> {
  const no = await editor();
  if (no) return fail(no);
  const actor = await getActor();
  if (!actor) return fail("Your session has ended. Sign in again.");
  const dealId = text(f, "dealId");
  const workedOn = text(f, "workedOn");
  const hours = numberIn(f, "hours", 0.25, 24);
  const description = text(f, "description");
  if (!isDate(workedOn)) return fail("Choose the date the work was done.");
  if (hours === "bad" || hours === null) return fail("Hours must be between 0.25 and 24.");
  if (!description) return fail("Say what the work was.");
  const supabase = await createClient();
  const { error } = await supabase.from("time_entries").insert({
    org_id: actor.orgId,
    deal_id: dealId,
    retainer_id: text(f, "retainerId") || null,
    worked_on: workedOn,
    hours,
    description,
    gap_code: text(f, "gapCode") || null,
    billable: f.get("billable") !== null,
  });
  if (error) return fail(`Couldn't log the time: ${error.message}`);
  return done(dealId, `${hours} h logged.`);
}

export async function deleteTime(_prev: FormState, f: FormData): Promise<FormState> {
  const no = await editor();
  if (no) return fail(no);
  const dealId = text(f, "dealId");
  const supabase = await createClient();
  const { error } = await supabase.from("time_entries").delete().eq("id", text(f, "id"));
  if (error) return fail(`Couldn't remove it: ${error.message}`);
  return done(dealId, "Removed.");
}

/**
 * Adds a month's retainer fee, or its overage, to the deal's fee lines. The
 * amount is worked out again here from the stored retainer and time log, so
 * it always matches the hour bank; a month can only be billed once.
 */
export async function raiseRetainerLine(_prev: FormState, f: FormData): Promise<FormState> {
  const no = await editor();
  if (no) return fail(no);
  const actor = await getActor();
  if (!actor) return fail("Your session has ended. Sign in again.");
  const dealId = text(f, "dealId");
  const month = text(f, "month");
  const kind = text(f, "kind");
  if (!/^\d{4}-\d{2}$/.test(month) || (kind !== "retainer" && kind !== "overage")) return fail("Unknown month.");

  const supabase = await createClient();
  const [r, e, fe] = await Promise.all([
    supabase.from("retainers").select("*").eq("id", text(f, "retainerId")).maybeSingle(),
    supabase.from("time_entries").select("worked_on, hours, billable").eq("deal_id", dealId),
    supabase.from("fees").select("id, kind, period_month, amount, description, invoiced_on, paid_on").eq("deal_id", dealId).in("kind", ["retainer", "overage"]),
  ]);
  if (!r.data) return fail("Retainer not found.");
  const ret: Retainer = {
    id: r.data.id,
    status: r.data.status,
    hoursPerMonth: Number(r.data.hours_per_month),
    hourlyRate: Number(r.data.hourly_rate),
    adminPct: Number(r.data.admin_pct),
    minTermMonths: r.data.min_term_months,
    rolloverMonths: r.data.rollover_months,
    overageCapHours: r.data.overage_cap_hours === null ? null : Number(r.data.overage_cap_hours),
    successCreditPct: Number(r.data.success_credit_pct),
    startOn: r.data.start_on,
    endOn: r.data.end_on,
    notes: r.data.notes,
  };
  const entries: TimeEntry[] = (e.data ?? []).map((x, i) => ({
    id: String(i),
    workedOn: x.worked_on,
    hours: Number(x.hours),
    billable: x.billable,
    description: "",
    gapCode: null,
    member: null,
  }));
  const fees: RetainerFee[] = (fe.data ?? []).map((x) => ({
    id: x.id,
    kind: x.kind,
    periodMonth: x.period_month,
    amount: Number(x.amount),
    description: x.description,
    invoicedOn: x.invoiced_on,
    paidOn: x.paid_on,
  }));
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date());
  const m = ledger(ret, entries, fees, today).find((x) => x.key === month);
  if (!m) return fail("That month isn't inside the retainer.");

  const amount = kind === "retainer" ? m.retainerFee : m.overageFee;
  if (amount <= 0) return fail("There's nothing to bill for that month.");
  const description =
    kind === "retainer"
      ? `Readiness retainer, ${monthLabel(month)} (${ret.hoursPerMonth} h)`
      : `Retainer overage, ${monthLabel(month)} (${m.overageBillable} h)`;
  const { error } = await supabase.from("fees").insert({
    org_id: actor.orgId,
    deal_id: dealId,
    kind,
    description,
    amount,
    period_month: `${month}-01`,
    sort: 1000,
  });
  if (error) {
    return fail(error.message.includes("fees_one_per_month") ? `${monthLabel(month)} is already billed.` : `Couldn't add it: ${error.message}`);
  }
  return done(dealId, `${description} added. Mark it invoiced when it goes out.`);
}
