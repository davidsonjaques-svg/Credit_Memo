"use server";

import { revalidatePath } from "next/cache";
import { getActor, getChecklist, getMember } from "@/lib/data";
import { CLIENT_STAGES, isClientStage, isHolder, neededDoc, receivedCount, stillNeeded } from "@/lib/portal";
import { createClient } from "@/lib/supabase/server";
import type { FormState } from "./deals";

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date());
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const fail = (error: string): FormState => ({ error, ok: null });
const done = (dealId: string, ok: string): FormState => {
  revalidatePath(`/deals/${dealId}`);
  revalidatePath(`/deals/${dealId}/client`);
  return { error: null, ok };
};

async function editor() {
  const [{ member }, actor] = await Promise.all([getMember(), getActor()]);
  if (!member || !actor) return { error: "Your session has ended. Sign in again.", orgId: "" };
  if (member.role === "viewer") return { error: "Viewers can't change what clients see.", orgId: "" };
  return { error: null, orgId: actor.orgId };
}

/** Publishes a snapshot to the client. The database fills in the client, amount, deal lead and version. */
export async function publishUpdate(_prev: FormState, f: FormData): Promise<FormState> {
  const who = await editor();
  if (who.error) return fail(who.error);

  const dealId = text(f, "dealId");
  const title = text(f, "title");
  const stage = text(f, "stage");
  const holder = text(f, "holder");
  const holderSince = text(f, "holderSince");
  const clientDue = text(f, "clientDue");
  const message = text(f, "message");
  if (!title) return fail("Give the deal a name the client will recognise.");
  if (!isClientStage(stage)) return fail("Pick a stage.");
  if (!isHolder(holder)) return fail("Say who has the next step.");
  if (!isDate(holderSince) || holderSince > today()) return fail("The next step's start date must be today or earlier.");
  if (clientDue && !isDate(clientDue)) return fail("Check the date you need the documents by.");
  if (!message) return fail("Write a short message to the client.");

  const at = CLIENT_STAGES.findIndex((s) => s.id === stage);
  const dates: Record<string, string> = {};
  for (const [i, s] of CLIENT_STAGES.entries()) {
    const v = text(f, `date_${s.id}`);
    if (!v) continue;
    if (!isDate(v)) return fail(`Check the date for ${s.label}.`);
    if (i < at && v > today()) return fail(`${s.label} is behind the current stage, so its date can't be in the future.`);
    if (i > at && v < today()) return fail(`The target for ${s.label} has already passed. Move it or clear it.`);
    dates[s.id] = v;
  }

  // Built from the checklist itself, so the client sees only what is on file
  const picked = new Set(f.getAll("docs").map(String));
  const { items } = await getChecklist(dealId);
  const documents = stillNeeded(items).filter((i) => picked.has(i.id)).map((i) => neededDoc(i, today()));
  const received = receivedCount(items);

  const supabase = await createClient();
  const { error } = await supabase.from("client_updates").insert({
    org_id: who.orgId,
    deal_id: dealId,
    title,
    stage,
    stage_dates: dates,
    holder,
    holder_since: holderSince,
    client_due: documents.length && clientDue ? clientDue : null,
    documents,
    docs_received: received,
    docs_total: received + documents.length,
    message,
    decline_shown: f.get("declineCalled") === "on",
  });
  if (error) {
    const named = /names a funder \((.+)\)/.exec(error.message)?.[1];
    if (named) return fail(`This names ${named}. Funder names stay internal, so take it out and publish again.`);
    return fail(`Couldn't publish: ${error.message}`);
  }
  return done(dealId, "Published. The client can see this now.");
}

export async function giveAccess(_prev: FormState, f: FormData): Promise<FormState> {
  const who = await editor();
  if (who.error) return fail(who.error);
  const dealId = text(f, "dealId");
  const fullName = text(f, "fullName");
  const email = text(f, "email").toLowerCase();
  if (!fullName) return fail("Type the person's name.");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail("Check the email address.");

  const supabase = await createClient();
  const { data: before } = await supabase
    .from("portal_access")
    .select("id, revoked_at")
    .eq("deal_id", dealId)
    .eq("email", email)
    .maybeSingle();
  if (before && !before.revoked_at) return fail("That person already has access to this deal.");
  const { error } = before
    ? await supabase.from("portal_access").update({ revoked_at: null }).eq("id", before.id)
    : await supabase.from("portal_access").insert({ org_id: who.orgId, deal_id: dealId, full_name: fullName, email });
  if (error) return fail(`Couldn't add them: ${error.message}`);
  return done(dealId, `${fullName} added.`);
}

export async function removeAccess(_prev: FormState, f: FormData): Promise<FormState> {
  const who = await editor();
  if (who.error) return fail(who.error);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("portal_access")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", text(f, "id"))
    .select("id");
  if (error || !data?.length) return fail(`Couldn't remove access${error ? `: ${error.message}` : "."}`);
  return done(text(f, "dealId"), "Access removed. It takes effect straight away.");
}
