"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getActor } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "./deals";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const list = (f: FormData, k: string) =>
  text(f, k)
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
const money = (raw: string): number | null | "bad" => {
  if (!raw) return null;
  const n = Number(raw.replace(/[\s,R]/gi, ""));
  return Number.isFinite(n) && n >= 0 ? n : "bad";
};

/** Adds a funder, or updates one when `id` is set. */
export async function saveFunder(_prev: FormState, f: FormData): Promise<FormState> {
  const actor = await getActor();
  if (!actor) return { error: "Your session has ended. Sign in again.", ok: null };

  const id = text(f, "id");
  const name = text(f, "name");
  if (!name) return { error: "The funder needs a name.", ok: null };

  const minAmount = money(text(f, "minAmount"));
  const maxAmount = money(text(f, "maxAmount"));
  if (minAmount === "bad" || maxAmount === "bad") return { error: "Ticket sizes must be numbers, in rand.", ok: null };
  if (minAmount !== null && maxAmount !== null && minAmount > maxAmount) {
    return { error: "The minimum ticket is bigger than the maximum.", ok: null };
  }
  const scoreRaw = text(f, "minReadinessScore");
  const score = scoreRaw ? Number(scoreRaw) : null;
  if (score !== null && (!Number.isInteger(score) || score < 0 || score > 100)) {
    return { error: "Minimum readiness score is a whole number from 0 to 100.", ok: null };
  }

  const whole = (k: string, max = 100000): number | null | "bad" => {
    const raw = text(f, k);
    if (!raw) return null;
    const v = Number(raw);
    return Number.isInteger(v) && v >= 0 && v <= max ? v : "bad";
  };
  const tradingMonths = whole("minTradingMonths", 600);
  const rdMax = whole("maxRdCount", 1000);
  const stmtMonths = whole("statementMonths", 24);
  const turnaround = whole("turnaroundDays", 1000);
  const turnover = money(text(f, "minMonthlyTurnover"));
  if ([tradingMonths, rdMax, stmtMonths, turnaround, turnover].includes("bad")) {
    return { error: "Matching rules must be whole numbers (turnover in rand).", ok: null };
  }
  const route = text(f, "route");
  const security = text(f, "securityRequired");
  const docs = [...f.getAll("docCodes").map(String), ...list(f, "requiredDocs")];
  const rules = f.has("route")
    ? {
        route: route === "fast_track" || route === "structured" ? route : null,
        min_trading_months: tradingMonths,
        min_monthly_turnover: turnover,
        max_rd_count: rdMax,
        statement_months: stmtMonths,
        security_required: security === "yes" ? true : security === "no" ? false : null,
        turnaround_days: turnaround,
        criteria_confirmed: f.get("criteriaConfirmed") !== null,
      }
    : {};

  const row = {
    name,
    kind: text(f, "kind") || null,
    instruments: list(f, "instruments"),
    min_amount: minAmount,
    max_amount: maxAmount,
    min_readiness_score: score,
    tests_hardest: text(f, "testsHardest") || null,
    required_docs: f.has("route") ? docs : list(f, "requiredDocs"),
    ...rules,
    contact_name: text(f, "contactName") || null,
    contact_email: text(f, "contactEmail") || null,
    contact_phone: text(f, "contactPhone") || null,
    notes: text(f, "notes") || null,
    active: f.get("active") === null && id ? false : true,
  };

  const supabase = await createClient();
  if (id) {
    const { error } = await supabase.from("funders").update(row).eq("id", id);
    if (error) return { error: friendly(error.message), ok: null };
    revalidatePath("/funders");
    revalidatePath(`/funders/${id}`);
    return { error: null, ok: "Saved." };
  }

  const { data, error } = await supabase
    .from("funders")
    .insert({ ...row, org_id: actor.orgId })
    .select("id")
    .single();
  if (error || !data) return { error: friendly(error?.message ?? ""), ok: null };
  revalidatePath("/funders");
  redirect(`/funders/${data.id}`);
}

function friendly(message: string) {
  if (message.includes("funders_org_name_uq")) return "A funder with that name is already on the panel.";
  if (/route|statement_months|criteria_confirmed/.test(message))
    return "Run supabase/matching_retainer.sql in Supabase first, then save the matching rules.";
  return `Couldn't save the funder: ${message}`;
}
