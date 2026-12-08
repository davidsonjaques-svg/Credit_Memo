"use client";

import { useActionState } from "react";
import { saveFunder } from "@/app/actions/funders";
import type { FormState } from "@/app/actions/deals";
import { FUNDER_KINDS, INSTRUMENTS } from "@/lib/constants";
import { DOC_CODES, docCode, type DocCode } from "@/lib/match";
import { Field, FormMessage, Input, Select, Submit, TextArea } from "./fields";

const initial: FormState = { error: null, ok: null };

export type FunderValues = {
  id?: string;
  name?: string;
  kind?: string | null;
  instruments?: string[];
  minAmount?: number | null;
  maxAmount?: number | null;
  minReadinessScore?: number | null;
  testsHardest?: string | null;
  requiredDocs?: string[];
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  notes?: string | null;
  active?: boolean;
  route?: "fast_track" | "structured" | null;
  minTradingMonths?: number | null;
  minMonthlyTurnover?: number | null;
  maxRdCount?: number | null;
  statementMonths?: number | null;
  securityRequired?: boolean | null;
  turnaroundDays?: number | null;
  criteriaConfirmed?: boolean;
};

export function FunderForm({ values = {}, compact = false }: { values?: FunderValues; compact?: boolean }) {
  const [state, action] = useActionState(saveFunder, initial);
  const editing = Boolean(values.id);

  return (
    <form action={action} className="flex flex-col gap-4">
      {editing ? <input type="hidden" name="id" value={values.id} /> : null}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
        <Field label="Funder name">
          <Input name="name" defaultValue={values.name ?? ""} required autoComplete="off" />
        </Field>
        <Field label="Type">
          <Input name="kind" list="funder-kinds" defaultValue={values.kind ?? ""} autoComplete="off" />
        </Field>
        {!compact ? (
          <>
            <Field label="Minimum ticket (R)">
              <Input name="minAmount" inputMode="decimal" defaultValue={values.minAmount ?? ""} />
            </Field>
            <Field label="Maximum ticket (R)">
              <Input name="maxAmount" inputMode="decimal" defaultValue={values.maxAmount ?? ""} />
            </Field>
          </>
        ) : null}
      </div>
      <datalist id="funder-kinds">
        {FUNDER_KINDS.map((k) => (
          <option key={k} value={k} />
        ))}
      </datalist>

      {!compact ? (
        <>
          <Field label="Instruments" hint={`Comma-separated, e.g. ${INSTRUMENTS.slice(0, 3).join(", ")}`}>
            <Input name="instruments" defaultValue={(values.instruments ?? []).join(", ")} />
          </Field>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
            <Field label="Minimum readiness score (0 to 100)">
              <Input name="minReadinessScore" type="number" min={0} max={100} defaultValue={values.minReadinessScore ?? ""} />
            </Field>
            <Field label="What they test hardest">
              <Input name="testsHardest" defaultValue={values.testsHardest ?? ""} />
            </Field>
          </div>
          <fieldset className="flex flex-col gap-4 rounded-lg border border-line p-4">
            <legend className="px-1 text-sm font-semibold">Matching rules</legend>
            <p className="-mt-1 text-xs text-muted">
              Used to match deals to this funder. Leave a field blank if you don&rsquo;t know it: it shows as &ldquo;to confirm&rdquo;, never as a fail.
            </p>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
              <Field label="Route" hint="Fast track: decides mainly on bank statements">
                <Select name="route" defaultValue={values.route ?? ""}>
                  <option value="">Not set</option>
                  <option value="fast_track">Fast track</option>
                  <option value="structured">Structured</option>
                </Select>
              </Field>
              <Field label="Minimum months trading">
                <Input name="minTradingMonths" type="number" min={0} defaultValue={values.minTradingMonths ?? ""} />
              </Field>
              <Field label="Minimum monthly turnover (R)">
                <Input name="minMonthlyTurnover" inputMode="decimal" defaultValue={values.minMonthlyTurnover ?? ""} />
              </Field>
              <Field label="Most returned debits allowed">
                <Input name="maxRdCount" type="number" min={0} defaultValue={values.maxRdCount ?? ""} />
              </Field>
              <Field label="Months of bank statements">
                <Input name="statementMonths" type="number" min={1} max={24} defaultValue={values.statementMonths ?? ""} />
              </Field>
              <Field label="Security required">
                <Select name="securityRequired" defaultValue={values.securityRequired === true ? "yes" : values.securityRequired === false ? "no" : ""}>
                  <option value="">Not set</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </Select>
              </Field>
              <Field label="Typical days to a decision">
                <Input name="turnaroundDays" type="number" min={0} defaultValue={values.turnaroundDays ?? ""} />
              </Field>
            </div>
            <div className="flex flex-col gap-2">
              <span className="text-sm font-medium">Documents they decide on</span>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2">
                {(Object.keys(DOC_CODES) as DocCode[]).map((c) => (
                  <label key={c} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="docCodes"
                      value={c}
                      defaultChecked={(values.requiredDocs ?? []).some((d) => docCode(d) === c)}
                      className="h-4 w-4 accent-[#0a1628]"
                    />
                    {DOC_CODES[c]}
                  </label>
                ))}
              </div>
            </div>
            <Field label="Other documents" hint="Comma-separated, anything not in the list above">
              <Input name="requiredDocs" defaultValue={(values.requiredDocs ?? []).filter((d) => docCode(d) === null).join(", ")} />
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="criteriaConfirmed" defaultChecked={values.criteriaConfirmed ?? false} className="h-4 w-4 accent-[#0a1628]" />
              These rules are confirmed with the funder (untick while they&rsquo;re still assumptions)
            </label>
          </fieldset>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
            <Field label="Contact person">
              <Input name="contactName" defaultValue={values.contactName ?? ""} />
            </Field>
            <Field label="Contact email">
              <Input name="contactEmail" type="email" defaultValue={values.contactEmail ?? ""} />
            </Field>
            <Field label="Contact phone">
              <Input name="contactPhone" type="tel" defaultValue={values.contactPhone ?? ""} />
            </Field>
          </div>
          <Field label="Notes">
            <TextArea name="notes" defaultValue={values.notes ?? ""} />
          </Field>
          {editing ? (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="active" defaultChecked={values.active ?? true} className="h-4 w-4" />
              On the active panel (untick to hide from dropdowns without losing history)
            </label>
          ) : null}
        </>
      ) : null}

      <FormMessage error={state.error} ok={state.ok} />
      <div>
        <Submit pendingText="Saving…">{editing ? "Save funder" : "Add funder"}</Submit>
      </div>
    </form>
  );
}
