import "server-only";
import { createClient } from "./supabase/server";

/** Must match CLIENT_STAGES in web/src/lib/portal.ts and the check in supabase/client_portal.sql. */
export const STAGES = [
  { id: "mandate", label: "Mandate signed" },
  { id: "information", label: "Information gathering" },
  { id: "diligence", label: "Due diligence" },
  { id: "submitted", label: "Submitted to funders" },
  { id: "terms", label: "Terms received" },
  { id: "approval", label: "Approval" },
  { id: "conditions", label: "Conditions met" },
  { id: "payout", label: "Payout" },
] as const;

export type DealSummary = { id: string; title: string; client_name: string; stage: string; published_at: string };

export type Deal = {
  title: string;
  clientName: string;
  amount: number;
  leadName: string | null;
  leadEmail: string | null;
  stage: string;
  stageDates: Record<string, string>;
  holder: "client" | "scaleforce" | "funder";
  holderSince: string;
  clientDue: string | null;
  documents: { name: string; hint: string | null }[];
  docsReceived: number;
  docsTotal: number;
  updates: { message: string; declined: boolean; at: string; by: string | null }[];
};

export async function getDeals(): Promise<DealSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("portal_deals");
  if (error) throw new Error(`Could not load deals: ${error.message}`);
  return data ?? [];
}

/** The latest published update, or null if this login has no access to the deal. */
export async function getDeal(id: string): Promise<Deal | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("portal_deal", { p_deal: id });
  if (error) throw new Error(`Could not load the deal: ${error.message}`);
  return data;
}

// ── Formatting, always in South African time ────────────────────────────────
const TZ = "Africa/Johannesburg";
const at = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00+02:00` : iso);

export const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());

/** 22 Jan, or 22 Jan 2028 when it isn't this year or next */
export function shortDate(iso: string): string {
  const far = Math.abs(Number(iso.slice(0, 4)) - Number(today().slice(0, 4))) > 1;
  return at(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(far ? { year: "numeric" } : {}), timeZone: TZ });
}
export const longDate = (iso: string) =>
  at(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: TZ });
/** Fri 8 Jan */
export const weekdayDate = (iso: string) =>
  at(iso).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: TZ }).replace(",", "");

/** R18.5 million, R862 500 */
export function rand(n: number): string {
  if (n >= 1_000_000) return `R${Number((n / 1_000_000).toFixed(2))} million`;
  return `R${Math.round(n).toString().replace(/\B(?=(\d{3})+$)/g, "\u00a0")}`;
}

/** What the client needs to know first. */
export function headline(d: Deal): { title: string; detail: string } {
  const days = Math.max(0, Math.round((Date.parse(today()) - Date.parse(d.holderSince)) / 864e5));
  const since = days === 0 ? "since today" : days === 1 ? "for 1 day" : `for ${days} days`;
  const n = d.documents.length;
  if (d.stage === "payout") return { title: "Your deal has reached payout", detail: "Your deal lead will confirm the details with you." };
  if (d.holder === "client") {
    const overdue = d.clientDue !== null && d.clientDue < today();
    return {
      title: n ? `We need ${n} ${n === 1 ? "document" : "documents"} from you` : "The next step is with you",
      detail: `With you ${since}.${
        n && d.clientDue
          ? overdue
            ? ` These were due by ${weekdayDate(d.clientDue)}, so your target dates may move.`
            : ` Please send ${n === 1 ? "it" : "them"} by ${weekdayDate(d.clientDue)} to keep your dates.`
          : n ? "" : " The latest update below says what we need."
      }`,
    };
  }
  if (d.holder === "funder") return { title: "Your application is with the funders", detail: `With them ${since}. Nothing needed from you right now.` };
  return { title: "We are working on your deal", detail: `With us ${since}. ${n ? "You can still send the documents listed below." : "Nothing needed from you right now."}` };
}
