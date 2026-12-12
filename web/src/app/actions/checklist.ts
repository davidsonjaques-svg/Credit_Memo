"use server";

import { revalidatePath } from "next/cache";
import { CHECK_STATUSES, type CheckStatus } from "@/lib/checklist";
import { getActor, getMember } from "@/lib/data";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "./deals";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date());
const fail = (error: string): FormState => ({ error, ok: null });
const done = (dealId: string, ok: string): FormState => {
  revalidatePath(`/deals/${dealId}`);
  revalidatePath(`/deals/${dealId}/pack`);
  revalidatePath("/dashboard");
  return { error: null, ok };
};
const setupHint = (m: string) => (/doc_checklist|start_doc_checklist/.test(m) ? "Run supabase/checklist.sql in Supabase first." : m);

async function editor() {
  const { member } = await getMember();
  if (!member) return { error: "Your session has ended. Sign in again.", member: null };
  if (member.role === "viewer") return { error: "Viewers can't change the checklist.", member: null };
  return { error: null, member };
}

export async function startChecklist(_prev: FormState, f: FormData): Promise<FormState> {
  const who = await editor();
  if (who.error) return fail(who.error);
  const dealId = text(f, "dealId");
  const groups = f.getAll("groups").map(String);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_doc_checklist", { p_deal: dealId, p_groups: groups.length ? groups : null });
  if (error) return fail(`Couldn't start the checklist: ${setupHint(error.message)}`);
  return done(dealId, data ? `${data} documents added to the checklist.` : "Those documents are already on the checklist.");
}

/** Sets an item's status; dates and the checker are filled in as it moves along. */
export async function setItemStatus(_prev: FormState, f: FormData): Promise<FormState> {
  const who = await editor();
  if (who.error || !who.member) return fail(who.error ?? "Not allowed.");
  const dealId = text(f, "dealId");
  const status = text(f, "status") as CheckStatus;
  if (!CHECK_STATUSES.includes(status)) return fail("Unknown status.");
  const naReason = text(f, "naReason");
  if (status === "na" && !naReason) return fail("Say why it doesn't apply.");

  const supabase = await createClient();
  const { data: cur } = await supabase.from("doc_checklist_items").select("requested_on, received_on").eq("id", text(f, "id")).maybeSingle();
  if (!cur) return fail("Item not found.");
  const patch: Record<string, unknown> = { status, na_reason: status === "na" ? naReason : null };
  if (status === "requested") patch.requested_on = cur.requested_on ?? today();
  if (status === "received" || status === "checked") patch.received_on = cur.received_on ?? today();
  if (status === "checked") {
    patch.checked_by = who.member.id;
    patch.checked_at = new Date().toISOString();
  } else {
    patch.checked_by = null;
    patch.checked_at = null;
  }
  if (status === "outstanding") patch.received_on = null;
  const { error } = await supabase.from("doc_checklist_items").update(patch).eq("id", text(f, "id"));
  if (error) return fail(`Couldn't update: ${error.message}`);
  return done(dealId, "Updated.");
}

export async function saveItemNote(_prev: FormState, f: FormData): Promise<FormState> {
  const who = await editor();
  if (who.error) return fail(who.error);
  const dealId = text(f, "dealId");
  const patch: Record<string, unknown> = { note: text(f, "note") || null };
  if (f.has("periodLabel")) patch.period_label = text(f, "periodLabel");
  const supabase = await createClient();
  const { error } = await supabase.from("doc_checklist_items").update(patch).eq("id", text(f, "id"));
  if (error) return fail(error.message.includes("duplicate") ? "Another line already uses that name." : `Couldn't save: ${error.message}`);
  return done(dealId, "Saved.");
}

/** Ticks a month of statements in or out; the item counts as received once every month is in. */
export async function toggleMonth(_prev: FormState, f: FormData): Promise<FormState> {
  const who = await editor();
  if (who.error) return fail(who.error);
  const dealId = text(f, "dealId");
  const month = text(f, "month");
  if (!/^\d{4}-\d{2}$/.test(month)) return fail("Unknown month.");
  const supabase = await createClient();
  const { data: cur } = await supabase
    .from("doc_checklist_items")
    .select("months_received, months_required, status, received_on")
    .eq("id", text(f, "id"))
    .maybeSingle();
  if (!cur) return fail("Item not found.");
  const set = new Set<string>(cur.months_received ?? []);
  if (set.has(month)) set.delete(month);
  else set.add(month);
  const months = [...set].sort();
  const patch: Record<string, unknown> = { months_received: months };
  const enough = cur.months_required ? months.length >= cur.months_required : false;
  if (enough && (cur.status === "outstanding" || cur.status === "requested")) {
    patch.status = "received";
    patch.received_on = cur.received_on ?? today();
  } else if (!enough && (cur.status === "received" || cur.status === "checked")) {
    patch.status = months.length ? "requested" : "outstanding";
    patch.received_on = null;
    patch.checked_by = null;
    patch.checked_at = null;
  }
  const { error } = await supabase.from("doc_checklist_items").update(patch).eq("id", text(f, "id"));
  if (error) return fail(`Couldn't update: ${error.message}`);
  return done(dealId, "Updated.");
}

/** Links an uploaded (or existing) deal document to a checklist item and marks it received. */
export async function linkDocument(itemId: string, dealId: string, documentId: string): Promise<{ error: string | null }> {
  const who = await editor();
  if (who.error) return { error: who.error };
  const supabase = await createClient();
  const { data: cur } = await supabase.from("doc_checklist_items").select("document_ids, status, received_on").eq("id", itemId).maybeSingle();
  if (!cur) return { error: "Item not found." };
  const ids = [...new Set([...(cur.document_ids ?? []), documentId])];
  const patch: Record<string, unknown> = { document_ids: ids };
  if (cur.status === "outstanding" || cur.status === "requested") {
    patch.status = "received";
    patch.received_on = cur.received_on ?? today();
  }
  const { error } = await supabase.from("doc_checklist_items").update(patch).eq("id", itemId);
  if (error) return { error: error.message };
  revalidatePath(`/deals/${dealId}`);
  revalidatePath(`/deals/${dealId}/pack`);
  return { error: null };
}

export async function unlinkDocument(_prev: FormState, f: FormData): Promise<FormState> {
  const who = await editor();
  if (who.error) return fail(who.error);
  const dealId = text(f, "dealId");
  const supabase = await createClient();
  const { data: cur } = await supabase.from("doc_checklist_items").select("document_ids").eq("id", text(f, "id")).maybeSingle();
  if (!cur) return fail("Item not found.");
  const ids = (cur.document_ids ?? []).filter((d: string) => d !== text(f, "documentId"));
  const { error } = await supabase.from("doc_checklist_items").update({ document_ids: ids }).eq("id", text(f, "id"));
  if (error) return fail(error.message);
  return done(dealId, "File removed from this item (it stays on the deal).");
}

export async function addSurety(_prev: FormState, f: FormData): Promise<FormState> {
  const who = await editor();
  if (who.error) return fail(who.error);
  const actor = await getActor();
  if (!actor) return fail("Your session has ended. Sign in again.");
  const dealId = text(f, "dealId");
  const name = text(f, "name");
  if (!name) return fail("Enter the surety's name.");
  const supabase = await createClient();
  const { data: t } = await supabase.from("doc_checklist_templates").select("*").eq("code", "surety_bs").maybeSingle();
  if (!t) return fail("Run supabase/checklist.sql in Supabase first.");
  const { error } = await supabase.from("doc_checklist_items").insert({
    org_id: actor.orgId,
    deal_id: dealId,
    template_code: "surety_bs",
    product_group: t.product_group,
    label: t.label,
    hint: t.hint,
    period_label: `Surety: ${name}`,
    doc_type: t.doc_type,
    sort: t.sort + 5,
  });
  if (error) return fail(error.message.includes("duplicate") ? "That surety is already on the list." : error.message);
  return done(dealId, `Added ${name}.`);
}

export async function removeItem(_prev: FormState, f: FormData): Promise<FormState> {
  const who = await editor();
  if (who.error) return fail(who.error);
  const dealId = text(f, "dealId");
  const supabase = await createClient();
  const { error } = await supabase.from("doc_checklist_items").delete().eq("id", text(f, "id")).eq("template_code", "surety_bs");
  if (error) return fail(error.message);
  return done(dealId, "Removed.");
}

/** Marks every outstanding item as requested today (after the request goes to the client). */
export async function markAllRequested(_prev: FormState, f: FormData): Promise<FormState> {
  const who = await editor();
  if (who.error) return fail(who.error);
  const dealId = text(f, "dealId");
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("doc_checklist_items")
    .update({ status: "requested", requested_on: today() }, { count: "exact" })
    .eq("deal_id", dealId)
    .eq("status", "outstanding");
  if (error) return fail(error.message);
  return done(dealId, `${count ?? 0} documents marked as requested today.`);
}

/** Records the verification pack as sent to a lender: a submission on the deal. */
export async function markPackSent(_prev: FormState, f: FormData): Promise<FormState> {
  const who = await editor();
  if (who.error || !who.member) return fail(who.error ?? "Not allowed.");
  const actor = await getActor();
  if (!actor) return fail("Your session has ended. Sign in again.");
  const dealId = text(f, "dealId");
  const funderId = text(f, "funderId");
  const sentOn = text(f, "sentOn") || today();
  const files = Number(text(f, "files") || 0);
  if (!funderId) return fail("Choose the lender it went to.");
  const note = `Verification pack sent ${sentOn} (${files} ${files === 1 ? "file" : "files"})`;

  const supabase = await createClient();
  const { data: open } = await supabase
    .from("submissions")
    .select("id, status, notes, submitted_on")
    .eq("deal_id", dealId)
    .eq("funder_id", funderId)
    .in("status", ["Preparing", "Submitted", "Info requested"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const res = open
    ? await supabase
        .from("submissions")
        .update({
          status: open.status === "Preparing" ? "Submitted" : open.status,
          submitted_on: open.submitted_on ?? sentOn,
          notes: [open.notes, note].filter(Boolean).join("\n"),
        })
        .eq("id", open.id)
    : await supabase.from("submissions").insert({ org_id: actor.orgId, deal_id: dealId, funder_id: funderId, status: "Submitted", submitted_on: sentOn, notes: note });
  if (res.error) return fail(`Couldn't record it: ${res.error.message}`);
  await supabase.from("activity_log").insert({ org_id: actor.orgId, deal_id: dealId, action: "pack.sent", detail: { funder_id: funderId, files, sent_on: sentOn } });
  return done(dealId, "Recorded as a submission on the deal.");
}
