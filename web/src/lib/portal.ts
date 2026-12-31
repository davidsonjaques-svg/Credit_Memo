/**
 * Client portal: the client-facing stages and the first draft of an update,
 * worked out from the deal file. Values must match supabase/client_portal.sql,
 * and CLIENT_STAGES must match portal/src/lib/deal.ts.
 */
import { expectedMonths, isIn, itemName, monthShort, type ChecklistItem } from "@/lib/checklist";
import type { Stage } from "@/lib/constants";

export const CLIENT_STAGES = [
  { id: "mandate", label: "Mandate signed" },
  { id: "information", label: "Information gathering" },
  { id: "diligence", label: "Due diligence" },
  { id: "submitted", label: "Submitted to funders" },
  { id: "terms", label: "Terms received" },
  { id: "approval", label: "Approval" },
  { id: "conditions", label: "Conditions met" },
  { id: "payout", label: "Payout" },
] as const;
export type ClientStage = (typeof CLIENT_STAGES)[number]["id"];

export const HOLDERS = [
  { id: "client", label: "Client" },
  { id: "scaleforce", label: "ScaleForce" },
  { id: "funder", label: "Funder" },
] as const;
export type Holder = (typeof HOLDERS)[number]["id"];

export const stageLabel = (id: string) => CLIENT_STAGES.find((s) => s.id === id)?.label ?? id;
export const holderLabel = (id: string) => HOLDERS.find((h) => h.id === id)?.label ?? id;
export const isClientStage = (v: string): v is ClientStage => CLIENT_STAGES.some((s) => s.id === v);
export const isHolder = (v: string): v is Holder => HOLDERS.some((h) => h.id === v);

export type NeededDoc = { name: string; hint: string | null };

export type PublishedUpdate = {
  version: number;
  title: string;
  stage: ClientStage;
  stageDates: Partial<Record<ClientStage, string>>;
  holder: Holder;
  holderSince: string;
  clientDue: string | null;
  documents: NeededDoc[];
  docsReceived: number;
  docsTotal: number;
  message: string;
  declineShown: boolean;
  publishedAt: string;
  publishedBy: string | null;
};

export type PortalContact = {
  id: string;
  fullName: string;
  email: string;
  linked: boolean;
  lastSeen: string | null;
};

/** The client stage that fits where the deal is. The person publishing can change it. */
export function suggestStage(
  stage: Stage,
  outcome: string,
  submissions: { status: string; accepted: boolean }[],
): ClientStage {
  if (outcome === "Funded") return "payout";
  if (submissions.some((s) => s.accepted)) return "conditions";
  if (submissions.some((s) => s.status === "Approved")) return "terms";
  switch (stage) {
    case "Lead":
      return "mandate";
    case "Intake":
      return "information";
    case "Lender Placement":
    case "Closed":
      return "submitted";
    default:
      return "diligence"; // Due Diligence, and our own Credit Committee
  }
}

/** Dates already known from the mandate and the stage history. */
export function knownDates(
  signedOn: string | null,
  history: { toStage: string; on: string }[],
): Partial<Record<ClientStage, string>> {
  const last = (stage: Stage) => history.filter((h) => h.toStage === stage).map((h) => h.on).sort().at(-1);
  const dates: Partial<Record<ClientStage, string>> = {};
  if (signedOn) dates.mandate = signedOn;
  const dd = last("Due Diligence");
  if (dd) dates.information = dd; // information gathering ended when due diligence began
  const placed = last("Lender Placement");
  if (placed) {
    dates.diligence = placed;
    dates.submitted = placed;
  }
  return dates;
}

/** Documents still needed, worded for the client. */
export const stillNeeded = (items: ChecklistItem[]) => items.filter((i) => i.required && !isIn(i));

export function neededDoc(i: ChecklistItem, todayIso: string): NeededDoc {
  let hint = i.hint;
  if (i.monthsRequired) {
    const missing = expectedMonths(i.monthsRequired, todayIso).filter((m) => !i.monthsReceived.includes(m));
    if (missing.length && missing.length < i.monthsRequired) hint = `Still needed for ${missing.map(monthShort).join(", ")}`;
  }
  return { name: itemName(i), hint };
}

export const receivedCount = (items: ChecklistItem[]) =>
  items.filter((i) => i.required && (i.status === "received" || i.status === "checked")).length;
