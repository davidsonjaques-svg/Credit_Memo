/**
 * Documents checklist: the standard list banks and investment funding
 * companies ask for, plus extra items by deal type. Shared by the deal file,
 * the verification pack, the stage gate and the dashboard.
 */

export const CHECK_STATUSES = ["outstanding", "requested", "received", "checked", "na"] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];
export const STATUS_LABEL: Record<CheckStatus, string> = {
  outstanding: "Outstanding",
  requested: "Requested",
  received: "Received",
  checked: "Checked",
  na: "Not applicable",
};
export const STATUS_TONE: Record<CheckStatus, "neutral" | "warn" | "gold" | "ok"> = {
  outstanding: "neutral",
  requested: "warn",
  received: "gold",
  checked: "ok",
  na: "neutral",
};

export const GROUP_LABEL: Record<string, string> = {
  standard: "Standard documents",
  property: "Property finance",
  acquisition: "Acquisition or buy-out",
  term: "Term finance",
};
export const GROUPS = ["standard", "property", "acquisition", "term"] as const;

export type ChecklistItem = {
  id: string;
  templateCode: string;
  group: string;
  label: string;
  hint: string | null;
  periodLabel: string;
  monthsRequired: number | null;
  monthsReceived: string[];
  docCode: string | null;
  docType: string;
  required: boolean;
  status: CheckStatus;
  requestedOn: string | null;
  receivedOn: string | null;
  checkedBy: string | null;
  checkedAt: string | null;
  naReason: string | null;
  note: string | null;
  documentIds: string[];
};

export const isIn = (i: Pick<ChecklistItem, "status">) => i.status === "received" || i.status === "checked" || i.status === "na";

/** Groups that fit a product (mirrors checklist_groups_for in SQL). */
export function groupsFor(product: string | null): string[] {
  const p = product ?? "";
  return [
    "standard",
    ...(/(property|development)/i.test(p) ? ["property"] : []),
    ...(/(acqui|buy-?out|\bmbo\b|\bmbi\b)/i.test(p) ? ["acquisition"] : []),
    ...(/term/i.test(p) ? ["term"] : []),
  ];
}

/** The months a statement item should cover: the last n complete months before `todayIso`. */
export function expectedMonths(n: number, todayIso: string): string[] {
  const [y, m] = todayIso.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - (n - i), 1));
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}
export const monthShort = (key: string) =>
  new Date(`${key}-01T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });

export type LenderRules = { name: string; route: "fast_track" | "structured" | null; docCodes: string[] };

/**
 * What a lender needs before the deal can be placed with it. Fast-track
 * lenders need only the documents they decide on (bank statements); banks and
 * other structured lenders need the full standard checklist.
 */
export function placementCheck(items: ChecklistItem[], lender: LenderRules | null) {
  const required = items.filter((i) => i.required);
  let needed: ChecklistItem[];
  let basis: string;
  if (lender?.route === "fast_track") {
    const codes = lender.docCodes.length ? lender.docCodes : ["bank_statements"];
    needed = required.filter((i) => i.docCode && codes.includes(i.docCode));
    basis = `${lender.name} decides on bank statements, so only those are needed`;
  } else {
    needed = required;
    basis = lender ? `${lender.name} needs the full documents checklist` : "Banks and investment funding companies need the full documents checklist";
  }
  const outstanding = needed.filter((i) => !isIn(i));
  return { needed, outstanding, done: needed.length - outstanding.length, ready: needed.length > 0 && outstanding.length === 0, basis };
}

export const itemName = (i: Pick<ChecklistItem, "label" | "periodLabel">) => (i.periodLabel ? `${i.label} (${i.periodLabel})` : i.label);

/** An email-ready list of what the client still has to send. */
export function outstandingText(items: ChecklistItem[], client: string, todayIso: string): string {
  const open = items.filter((i) => i.required && !isIn(i));
  const lines = open.map((i) => {
    let extra = i.hint ? ` (${i.hint.replace(/\.$/, "")})` : "";
    if (i.monthsRequired) {
      const missing = expectedMonths(i.monthsRequired, todayIso).filter((m) => !i.monthsReceived.includes(m));
      if (missing.length && missing.length < i.monthsRequired) extra = `: still needed for ${missing.map(monthShort).join(", ")}`;
    }
    return `• ${itemName(i)}${extra}`;
  });
  return [
    `Documents still outstanding for ${client}:`,
    "",
    ...lines,
    "",
    "Please send these through at your earliest convenience so we can complete the submission.",
  ].join("\n");
}
