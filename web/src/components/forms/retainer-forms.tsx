"use client";

import { useActionState } from "react";
import type { FormState } from "@/app/actions/deals";
import { activateRetainer, deleteTime, endRetainer, logTime, raiseRetainerLine, saveRetainer } from "@/app/actions/retainer";
import { Field, FormMessage, Input, Select, Submit, TextArea } from "./fields";

const initial: FormState = { error: null, ok: null };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date());

export type RetainerValues = {
  id?: string;
  hoursPerMonth: number;
  hourlyRate: number;
  adminPct: number; // 0.10
  minTermMonths: number;
  rolloverMonths: number;
  overageCapHours: number | null;
  successCreditPct: number;
  notes: string | null;
};

export function RetainerForm({ dealId, values, submitLabel }: { dealId: string; values: RetainerValues; submitLabel: string }) {
  const [state, action] = useActionState(saveRetainer, initial);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="dealId" value={dealId} />
      {values.id ? <input type="hidden" name="id" value={values.id} /> : null}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-4">
        <Field label="Hours a month">
          <Input name="hoursPerMonth" inputMode="decimal" defaultValue={values.hoursPerMonth} />
        </Field>
        <Field label="Hourly rate (R)">
          <Input name="hourlyRate" inputMode="decimal" defaultValue={values.hourlyRate} />
        </Field>
        <Field label="Admin (%)">
          <Input name="adminPct" inputMode="decimal" defaultValue={Math.round(values.adminPct * 1000) / 10} />
        </Field>
        <Field label="Minimum term (months)">
          <Input name="minTermMonths" type="number" min={1} max={36} defaultValue={values.minTermMonths} />
        </Field>
        <Field label="Unused hours roll over for" hint="Then they expire">
          <Select name="rolloverMonths" defaultValue={values.rolloverMonths}>
            <option value={0}>No rollover</option>
            <option value={1}>1 month</option>
            <option value={2}>2 months</option>
            <option value={3}>3 months</option>
          </Select>
        </Field>
        <Field label="Overage cap (hours a month)" hint="More needs the client's approval">
          <Input name="overageCapHours" inputMode="decimal" defaultValue={values.overageCapHours ?? ""} />
        </Field>
        <Field label="Credit against success fee" hint="Cap, as % of the success fee">
          <Input name="successCreditPct" inputMode="decimal" defaultValue={values.successCreditPct} />
        </Field>
      </div>
      <Field label="Scope notes" hint="What the retainer covers; anything else is quoted separately">
        <TextArea name="notes" rows={3} defaultValue={values.notes ?? ""} />
      </Field>
      <FormMessage error={state.error} ok={state.ok} />
      <div>
        <Submit pendingText="Saving…">{submitLabel}</Submit>
      </div>
    </form>
  );
}

export function ActivateForm({ dealId, id }: { dealId: string; id: string }) {
  const [state, action] = useActionState(activateRetainer, initial);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="dealId" value={dealId} />
      <input type="hidden" name="id" value={id} />
      <Field label="Signed; starts on">
        <Input name="startOn" type="date" defaultValue={today()} />
      </Field>
      <Submit pendingText="Saving…">Mark signed</Submit>
      <FormMessage error={state.error} ok={state.ok} />
    </form>
  );
}

export function EndForm({ dealId, id }: { dealId: string; id: string }) {
  const [state, action] = useActionState(endRetainer, initial);
  return (
    <form action={action} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="dealId" value={dealId} />
      <input type="hidden" name="id" value={id} />
      <Field label="Ends on">
        <Input name="endOn" type="date" defaultValue={today()} />
      </Field>
      <Submit pendingText="Saving…">End retainer</Submit>
      <FormMessage error={state.error} ok={state.ok} />
    </form>
  );
}

export function TimeForm({ dealId, retainerId, gaps }: { dealId: string; retainerId: string | null; gaps: { code: string; title: string }[] }) {
  const [state, action] = useActionState(logTime, initial);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="dealId" value={dealId} />
      {retainerId ? <input type="hidden" name="retainerId" value={retainerId} /> : null}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3">
        <Field label="Date">
          <Input name="workedOn" type="date" defaultValue={today()} />
        </Field>
        <Field label="Hours">
          <Input name="hours" inputMode="decimal" placeholder="1.5" />
        </Field>
        <Field label="Gap it closes">
          <Select name="gapCode" defaultValue="">
            <option value="">General / not a gap</option>
            {gaps.map((g) => (
              <option key={g.code} value={g.code}>
                {g.title}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Field label="What was done">
        <Input name="description" placeholder="Rebuilt management accounts to October" />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="billable" defaultChecked className="h-4 w-4 accent-[#0a1628]" />
        Billable
      </label>
      <FormMessage error={state.error} ok={state.ok} />
      <div>
        <Submit pendingText="Logging…">Log time</Submit>
      </div>
    </form>
  );
}

export function DeleteTimeButton({ dealId, id }: { dealId: string; id: string }) {
  const [state, action] = useActionState(deleteTime, initial);
  return (
    <form action={action}>
      <input type="hidden" name="dealId" value={dealId} />
      <input type="hidden" name="id" value={id} />
      <button type="submit" aria-label="Remove this entry" className="h-8 rounded-md border border-line px-2 text-xs text-muted">
        Remove
      </button>
      {state.error ? <span className="ml-2 text-xs text-bad">{state.error}</span> : null}
    </form>
  );
}

export function RaiseLineButton({ dealId, retainerId, month, kind, label }: { dealId: string; retainerId: string; month: string; kind: "retainer" | "overage"; label: string }) {
  const [state, action] = useActionState(raiseRetainerLine, initial);
  return (
    <form action={action} className="inline-flex flex-col items-end gap-1">
      <input type="hidden" name="dealId" value={dealId} />
      <input type="hidden" name="retainerId" value={retainerId} />
      <input type="hidden" name="month" value={month} />
      <input type="hidden" name="kind" value={kind} />
      <button type="submit" className="h-8 whitespace-nowrap rounded-md bg-navy px-2.5 text-xs font-semibold text-white">
        {label}
      </button>
      {state.error ? <span className="text-xs text-bad">{state.error}</span> : null}
    </form>
  );
}
