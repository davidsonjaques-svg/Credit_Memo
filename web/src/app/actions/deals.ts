"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { OUTCOMES, STAGES, type Outcome, type Stage } from "@/lib/constants";
import { getActor, getMember } from "@/lib/data";
import { resolveFunder } from "@/lib/funder-resolve";
import { createClient } from "@/lib/supabase/server";

/**
 * Every write runs as the signed-in user, so Row Level Security (org isolation
 * plus two-factor) is enforced by the database. The checks here are for clear
 * error messages, not for security.
 */

export type FormState = { error: string | null; ok: string | null };

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const isStage = (v: string): v is Stage => (STAGES as readonly string[]).includes(v);
const isOutcome = (v: string): v is Outcome => (OUTCOMES as readonly string[]).includes(v);

function amount(raw: string): number | null {
  const n = Number(raw.replace(/[\s,R]/gi, ""));
  return Number.isFinite(n) && n >= 0 ? n : null;
}

const notSignedIn: FormState = {
  error: "Your session has ended, or your login isn't linked to a team member. Sign in again.",
  ok: null,
};

// ── New deal ────────────────────────────────────────────────────────────────
export async function createDeal(_prev: FormState, f: FormData): Promise<FormState> {
  const actor = await getActor();
  if (!actor) return notSignedIn;

  const clientId = text(f, "clientId");
  const newClient = text(f, "newClient");
  const dealName = text(f, "dealName");
  const funding = amount(text(f, "fundingRequired"));
  const stage = text(f, "stage") || "Lead";
  const ownerId = text(f, "ownerId") || null;

  if (!clientId && !newClient) return { error: "Choose a client or type a new client's name.", ok: null };
  if (!dealName) return { error: "Give the deal a name, for example the property or facility.", ok: null };
  if (funding === null) return { error: "Funding required must be a number, in rand.", ok: null };
  if (!isStage(stage) || stage === "Closed") return { error: "Pick an opening stage.", ok: null };

  const supabase = await createClient();

  let client = clientId;
  if (!client) {
    // Reuse an existing client with the same name (names are unique per org, ignoring case)
    const escaped = newClient.replace(/[\\%_]/g, (c) => `\\${c}`);
    const { data: existing } = await supabase
      .from("clients")
      .select("id")
      .ilike("legal_name", escaped)
      .maybeSingle();
    if (existing) {
      client = existing.id;
    } else {
      const { data: created, error } = await supabase
        .from("clients")
        .insert({ org_id: actor.orgId, legal_name: newClient })
        .select("id")
        .single();
      if (error || !created) return { error: `Couldn't create the client: ${error?.message}`, ok: null };
      client = created.id;
    }
  }

  const funder = await resolveFunder(supabase, actor.orgId, text(f, "funderId"), text(f, "newFunder"));
  if (funder.error) return { error: funder.error, ok: null };

  const { data: deal, error } = await supabase
    .from("deals")
    .insert({
      org_id: actor.orgId,
      client_id: client,
      deal_name: dealName,
      product: text(f, "product") || null,
      funder_id: funder.id,
      funder: funder.name,
      funding_required: funding,
      stage,
      owner_id: ownerId,
      notes: text(f, "notes") || null,
    })
    .select("id")
    .single();
  if (error || !deal) return { error: `Couldn't save the deal: ${error?.message}`, ok: null };

  await supabase
    .from("activity_log")
    .insert({ org_id: actor.orgId, deal_id: deal.id, action: "deal.created", detail: { source: "web" } });

  revalidatePath("/");
  redirect(`/deals/${deal.id}`);
}

// ── Move stage / set outcome ────────────────────────────────────────────────
export async function moveStage(_prev: FormState, f: FormData): Promise<FormState> {
  const actor = await getActor();
  if (!actor) return notSignedIn;

  const dealId = text(f, "dealId");
  const stage = text(f, "stage");
  const outcomeRaw = text(f, "outcome");

  if (!isStage(stage)) return { error: "Pick a stage.", ok: null };
  const outcome: Outcome = stage === "Closed" ? (outcomeRaw as Outcome) : "In Progress";
  if (!isOutcome(outcome) || (stage === "Closed" && outcome === "In Progress")) {
    return { error: "A closed deal needs an outcome: funded, declined or withdrawn.", ok: null };
  }

  const supabase = await createClient();
  const { data: before } = await supabase
    .from("deals")
    .select("stage, outcome")
    .eq("id", dealId)
    .maybeSingle();
  if (!before) return { error: "That deal can't be found.", ok: null };
  if (before.stage === stage && before.outcome === outcome) {
    return { error: null, ok: "Nothing to change: the deal is already there." };
  }

  // Lender Placement: everything the chosen lender needs must be in
  const patch: Record<string, unknown> = { stage, outcome };
  if (stage === "Lender Placement" && before.stage !== "Lender Placement") {
    const gate = await placementGate(supabase, f, dealId, actor.orgId);
    if (gate.error) return { error: gate.error, ok: null };
    if (gate.funderId) patch.funder_id = gate.funderId;
  }

  // The stage-history trigger records the move, who made it and when
  const { error } = await supabase.from("deals").update(patch).eq("id", dealId);
  if (error) return { error: `Couldn't move the deal: ${error.message}`, ok: null };

  if (before.outcome !== outcome) {
    await supabase
      .from("activity_log")
      .insert({ org_id: actor.orgId, deal_id: dealId, action: "deal.outcome", detail: { outcome } });
  }

  revalidatePath(`/deals/${dealId}`);
  revalidatePath("/");
  return { error: null, ok: stage === "Closed" ? `Closed as ${outcome}.` : `Moved to ${stage}.` };
}

/**
 * The documents gate before Lender Placement. Fast-track lenders need only the
 * documents they decide on; banks and other structured lenders need the full
 * checklist. Approvers can override with a reason, which is logged.
 */
async function placementGate(
  supabase: Awaited<ReturnType<typeof createClient>>,
  f: FormData,
  dealId: string,
  orgId: string,
): Promise<{ error: string | null; funderId: string | null }> {
  const funderId = text(f, "funderId");
  if (!funderId) return { error: "Choose the lender you're placing the deal with.", funderId: null };

  const items = await supabase
    .from("doc_checklist_items")
    .select("label, period_label, required, status, doc_code")
    .eq("deal_id", dealId);
  if (items.error) return { error: null, funderId }; // checklist.sql not run yet: no gate

  let funder = await supabase.from("funders").select("name, route, required_docs").eq("id", funderId).maybeSingle();
  if (funder.error) funder = await supabase.from("funders").select("name, required_docs").eq("id", funderId).maybeSingle();
  if (!funder.data) return { error: "That lender isn't on the panel.", funderId: null };
  const { docCode } = await import("@/lib/match");
  const { placementCheck, itemName } = await import("@/lib/checklist");
  const fd = funder.data as { name: string; route?: "fast_track" | "structured" | null; required_docs: string[] | null };
  const lender = {
    name: fd.name,
    route: fd.route ?? null,
    docCodes: (fd.required_docs ?? []).map(docCode).filter((c): c is NonNullable<typeof c> => c !== null),
  };
  const check = placementCheck(
    (items.data ?? []).map((i) => ({
      label: i.label,
      periodLabel: i.period_label,
      required: i.required,
      status: i.status,
      docCode: i.doc_code,
    })) as unknown as Parameters<typeof placementCheck>[0],
    lender,
  );
  if (check.ready) return { error: null, funderId };

  const reason = text(f, "overrideReason");
  if (f.get("override") !== null) {
    const { member } = await getMember();
    const { data: me } = member
      ? await supabase.from("members").select("can_approve").eq("id", member.id).maybeSingle()
      : { data: null };
    if (!me?.can_approve) return { error: "Only Jaques, Zach or Shaun can override the documents check.", funderId: null };
    if (!reason) return { error: "Give a reason for overriding the documents check.", funderId: null };
    await supabase.from("activity_log").insert({
      org_id: orgId,
      deal_id: dealId,
      action: "deal.placement_override",
      detail: { funder: lender.name, outstanding: check.outstanding.map((i) => itemName(i)), reason },
    });
    return { error: null, funderId };
  }

  if (!check.needed.length) {
    return { error: "Start the documents checklist on the deal file before placing it with a lender.", funderId: null };
  }
  const list = check.outstanding.slice(0, 5).map((i) => itemName(i)).join("; ");
  const more = check.outstanding.length > 5 ? ` and ${check.outstanding.length - 5} more` : "";
  return {
    error: `${check.done} of ${check.needed.length} documents are in for ${lender.name}. Still outstanding: ${list}${more}.`,
    funderId: null,
  };
}

// ── Edit details ────────────────────────────────────────────────────────────
const LABELS: Record<string, string> = {
  deal_name: "deal name",
  product: "product",
  funder: "funder",
  funder_id: "funder",
  funding_required: "funding required",
  owner_id: "deal lead",
};

export async function updateDetails(_prev: FormState, f: FormData): Promise<FormState> {
  const actor = await getActor();
  if (!actor) return notSignedIn;

  const dealId = text(f, "dealId");
  const funding = amount(text(f, "fundingRequired"));
  if (!text(f, "dealName")) return { error: "The deal needs a name.", ok: null };
  if (funding === null) return { error: "Funding required must be a number, in rand.", ok: null };

  const supabase = await createClient();
  const funder = await resolveFunder(supabase, actor.orgId, text(f, "funderId"), text(f, "newFunder"));
  if (funder.error) return { error: funder.error, ok: null };

  const next: Record<string, string | number | null> = {
    deal_name: text(f, "dealName"),
    product: text(f, "product") || null,
    funder_id: funder.id,
    funder: funder.name,
    funding_required: funding,
    owner_id: text(f, "ownerId") || null,
  };

  const { data: before } = await supabase
    .from("deals")
    .select("deal_name, product, funder_id, funder, funding_required, owner_id")
    .eq("id", dealId)
    .maybeSingle();
  if (!before) return { error: "That deal can't be found.", ok: null };

  const changed = Object.keys(next).filter((k) => {
    const old = (before as Record<string, unknown>)[k];
    return k === "funding_required" ? Number(old) !== next[k] : (old ?? null) !== next[k];
  });
  if (changed.length === 0) return { error: null, ok: "No changes to save." };

  const update = Object.fromEntries(changed.map((k) => [k, next[k]]));
  const { error } = await supabase.from("deals").update(update).eq("id", dealId);
  if (error) return { error: `Couldn't save: ${error.message}`, ok: null };

  await supabase.from("activity_log").insert({
    org_id: actor.orgId,
    deal_id: dealId,
    action: "deal.updated",
    detail: { fields: [...new Set(changed.map((k) => LABELS[k] ?? k))] },
  });

  revalidatePath(`/deals/${dealId}`);
  revalidatePath("/");
  return { error: null, ok: "Saved." };
}

// ── Add a note ──────────────────────────────────────────────────────────────
export async function addNote(_prev: FormState, f: FormData): Promise<FormState> {
  const actor = await getActor();
  if (!actor) return notSignedIn;

  const dealId = text(f, "dealId");
  const note = text(f, "note");
  if (!note) return { error: "Write the note first.", ok: null };
  if (note.length > 4000) return { error: "Keep notes under 4,000 characters.", ok: null };

  const supabase = await createClient();
  const { error } = await supabase
    .from("activity_log")
    .insert({ org_id: actor.orgId, deal_id: dealId, action: "note.added", detail: { text: note } });
  if (error) return { error: `Couldn't save the note: ${error.message}`, ok: null };

  revalidatePath(`/deals/${dealId}`);
  return { error: null, ok: "Note added." };
}
