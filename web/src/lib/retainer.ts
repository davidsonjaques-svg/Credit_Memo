/**
 * Readiness retainer: a monthly bank of billable hours, paid in advance.
 *
 *   · Each month adds `hoursPerMonth` to the bank.
 *   · Billable time uses the oldest hours first. Unused hours roll over for
 *     `rolloverMonths` (default 1), then expire.
 *   · Time beyond the bank is overage, billed at the hourly rate (plus admin)
 *     up to `overageCapHours` a month; anything above the cap needs the
 *     client's approval before it can be billed.
 *   · Retainer and overage fees paid are credited against the success fee,
 *     capped at `successCreditPct` of the success fee (15% agreed).
 *
 * Shared by the page (display) and the server (raising the monthly lines),
 * so both always agree.
 */

export type Retainer = {
  id: string;
  status: "proposed" | "active" | "ended";
  hoursPerMonth: number;
  hourlyRate: number;
  adminPct: number;
  minTermMonths: number;
  rolloverMonths: number;
  overageCapHours: number | null;
  successCreditPct: number;
  startOn: string | null;
  endOn: string | null;
  notes: string | null;
};

export type TimeEntry = {
  id: string;
  workedOn: string;
  hours: number;
  description: string;
  gapCode: string | null;
  billable: boolean;
  member: string | null;
};

export type RetainerFee = {
  id: string;
  kind: "retainer" | "overage";
  periodMonth: string | null; // YYYY-MM-01
  amount: number;
  description: string;
  invoicedOn: string | null;
  paidOn: string | null;
};

export const round100 = (v: number) => Math.round(v / 100) * 100;
export const monthlyFee = (r: Pick<Retainer, "hoursPerMonth" | "hourlyRate" | "adminPct">) =>
  round100(r.hoursPerMonth * r.hourlyRate * (1 + r.adminPct));
export const hoursFee = (hours: number, r: Pick<Retainer, "hourlyRate" | "adminPct">) => round100(hours * r.hourlyRate * (1 + r.adminPct));

const monthKey = (iso: string) => iso.slice(0, 7);
const monthStart = (key: string) => `${key}-01`;
function addMonths(key: string, n: number) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
export const monthLabel = (key: string) =>
  new Date(`${key}-01T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

export type LedgerMonth = {
  key: string;            // YYYY-MM
  label: string;
  allowance: number;
  carriedIn: number;      // unexpired hours from earlier months
  used: number;           // billable hours logged
  nonBillable: number;
  expired: number;        // hours that lapsed at the end of this month
  overage: number;        // billable hours beyond the bank
  overageBillable: number; // within the monthly cap
  overageOverCap: number; // needs the client's approval
  carriedOut: number;
  retainerFee: number;
  overageFee: number;
  retainerLine: RetainerFee | null;
  overageLine: RetainerFee | null;
};

/** Month-by-month hour bank from the start month to the end month (or this month). */
export function ledger(r: Retainer, entries: TimeEntry[], fees: RetainerFee[], todayIso: string): LedgerMonth[] {
  if (!r.startOn || r.status === "proposed") return [];
  const first = monthKey(r.startOn);
  const lastKey = monthKey(r.endOn && r.endOn < todayIso ? r.endOn : todayIso);
  const out: LedgerMonth[] = [];
  let buckets: { hours: number; expiresAfter: string }[] = []; // FIFO, oldest first

  for (let key = first, guard = 0; key <= lastKey && guard < 120; key = addMonths(key, 1), guard++) {
    const allowance = r.hoursPerMonth;
    const carriedIn = buckets.reduce((s, b) => s + b.hours, 0);
    buckets.push({ hours: allowance, expiresAfter: addMonths(key, r.rolloverMonths) });

    const inMonth = entries.filter((e) => monthKey(e.workedOn) === key);
    const used = inMonth.filter((e) => e.billable).reduce((s, e) => s + e.hours, 0);
    const nonBillable = inMonth.filter((e) => !e.billable).reduce((s, e) => s + e.hours, 0);

    let need = used;
    for (const b of buckets) {
      const take = Math.min(b.hours, need);
      b.hours -= take;
      need -= take;
      if (need <= 0) break;
    }
    const overage = Math.max(0, need);
    const cap = r.overageCapHours ?? Infinity;
    const overageBillable = Math.min(overage, cap);
    const overageOverCap = overage - overageBillable;

    // Hours whose rollover ends this month lapse
    const expired = buckets.filter((b) => b.expiresAfter <= key).reduce((s, b) => s + b.hours, 0);
    buckets = buckets.filter((b) => b.expiresAfter > key && b.hours > 0);
    const carriedOut = buckets.reduce((s, b) => s + b.hours, 0);

    const retainerLine = fees.find((f) => f.kind === "retainer" && f.periodMonth?.startsWith(key)) ?? null;
    const overageLine = fees.find((f) => f.kind === "overage" && f.periodMonth?.startsWith(key)) ?? null;
    out.push({
      key,
      label: monthLabel(key),
      allowance,
      carriedIn: round1(carriedIn),
      used: round1(used),
      nonBillable: round1(nonBillable),
      expired: round1(expired),
      overage: round1(overage),
      overageBillable: round1(overageBillable),
      overageOverCap: round1(overageOverCap),
      carriedOut: round1(carriedOut),
      retainerFee: monthlyFee(r),
      overageFee: hoursFee(overageBillable, r),
      retainerLine,
      overageLine,
    });
  }
  return out;
}

const round1 = (v: number) => Math.round(v * 10) / 10;

/** Credit against the success fee: retainer fees paid, capped at a % of the success fee. */
export function successCredit(r: Retainer, fees: RetainerFee[], successFee: number) {
  const paid = fees.filter((f) => f.paidOn).reduce((s, f) => s + f.amount, 0);
  const cap = (successFee * r.successCreditPct) / 100;
  return { paid, cap, credit: Math.min(paid, cap) };
}

/** A starting retainer from the readiness quote: ScaleForce hours spread over the time to readiness. */
export function suggestRetainer(billableHours: number, weeksToReady: number) {
  const months = Math.max(3, Math.ceil(weeksToReady / 4.33));
  const perMonth = Math.max(10, Math.ceil(billableHours / months / 5) * 5);
  return { months, hoursPerMonth: perMonth };
}

export { monthStart };
