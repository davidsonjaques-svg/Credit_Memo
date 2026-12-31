"use client";

import { startTransition, useActionState, useState } from "react";
import type { FormState } from "@/app/actions/deals";
import { publishUpdate } from "@/app/actions/portal";
import { Field, FormMessage, Input, Select, TextArea } from "@/components/forms/fields";
import { Card } from "@/components/ui";
import { day, rand } from "@/lib/format";
import {
  CLIENT_STAGES,
  HOLDERS,
  holderLabel,
  stageLabel,
  type ClientStage,
  type Holder,
  type NeededDoc,
  type PublishedUpdate,
} from "@/lib/portal";

export type Draft = {
  title: string;
  stage: ClientStage;
  dates: Partial<Record<ClientStage, string>>;
  holder: Holder;
  clientDue: string;
};

export function PublishForm({
  dealId,
  client,
  amount,
  internalStage,
  draft,
  last,
  needed,
  received,
  newDeclines,
  todayIso,
}: {
  dealId: string;
  client: string;
  amount: number;
  internalStage: string;
  draft: Draft;
  last: PublishedUpdate | null;
  needed: (NeededDoc & { id: string })[];
  received: number;
  newDeclines: number;
  todayIso: string;
}) {
  const [title, setTitle] = useState(draft.title);
  const [stage, setStage] = useState(draft.stage);
  const [dates, setDates] = useState(draft.dates);
  const [holder, setHolder] = useState(draft.holder);
  const [since, setSince] = useState(last && last.holder === draft.holder ? last.holderSince : todayIso);
  const [due, setDue] = useState(draft.clientDue);
  const [docs, setDocs] = useState(() => new Set(needed.map((d) => d.id)));
  const [message, setMessage] = useState("");
  const [called, setCalled] = useState(false);
  const [state, action, pending] = useActionState(async (prev: FormState, f: FormData) => {
    const result = await publishUpdate(prev, f);
    if (result.ok) {
      setMessage("");
      setCalled(false);
    }
    return result;
  }, { error: null, ok: null });

  const at = CLIENT_STAGES.findIndex((s) => s.id === stage);
  const chosen = needed.filter((d) => docs.has(d.id));
  const was = (now: string, before: string | undefined) =>
    last && before && now !== before ? `The client sees “${before}” now` : undefined;
  const moved = CLIENT_STAGES.filter(
    (s, i) => i > at && last?.stageDates[s.id] && dates[s.id] !== last.stageDates[s.id],
  );
  const pickHolder = (h: Holder) => {
    setHolder(h);
    setSince(last && last.holder === h ? last.holderSince : todayIso);
  };

  return (
    <form
      onSubmit={(e) => {
        // Not a form action: React would reset the fields, losing the message if publishing fails
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        startTransition(() => action(f));
      }}
      className="flex flex-wrap items-start gap-6"
    >
      <input type="hidden" name="dealId" value={dealId} />
      <div className="flex min-w-0 flex-[999_1_520px] flex-col gap-5">
        <Card className="flex flex-col gap-5">
          <h2 className="text-base font-semibold">{last ? "Next update" : "First update"}</h2>
          <Field label="Deal name the client sees" hint={was(title, last?.title)}>
            <Input name="title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Stage" hint={was(stageLabel(stage), last ? stageLabel(last.stage) : undefined) ?? `Deal Suite stage: ${internalStage}`}>
              <Select name="stage" value={stage} onChange={(e) => setStage(e.target.value as ClientStage)}>
                {CLIENT_STAGES.map((s) => (
                  <option key={s.id} value={s.id}>{s.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="Who has the next step" hint={was(holderLabel(holder), last ? holderLabel(last.holder) : undefined)}>
              <Select name="holder" value={holder} onChange={(e) => pickHolder(e.target.value as Holder)}>
                {HOLDERS.map((h) => (
                  <option key={h.id} value={h.id}>{h.label}</option>
                ))}
              </Select>
            </Field>
            <Field label="They have had it since">
              <Input name="holderSince" type="date" value={since} max={todayIso} onChange={(e) => setSince(e.target.value)} required />
            </Field>
          </div>

          <fieldset className="border-t border-sand-2 pt-4">
            <legend className="float-left w-full text-sm font-semibold">Dates</legend>
            <p className="clear-both text-[13px] text-muted">
              Finished stages show the date they were done. Later ones show as targets. Leave a date empty to show none.
            </p>
            <div className="mt-3 grid gap-x-5 gap-y-3 sm:grid-cols-2">
              {CLIENT_STAGES.map((s, i) =>
                i === at ? null : (
                  <Field key={s.id} label={`${s.label}${i > at ? ", target" : ""}`}>
                    <Input
                      name={`date_${s.id}`}
                      type="date"
                      value={dates[s.id] ?? ""}
                      onChange={(e) => setDates({ ...dates, [s.id]: e.target.value || undefined })}
                    />
                  </Field>
                ),
              )}
            </div>
            {moved.length ? (
              <p className="mt-3 rounded-lg bg-warn-tint px-3 py-2 text-sm text-warn">
                The client was told{" "}
                {moved.map((s) => `${day(last!.stageDates[s.id]!)} for ${s.label.toLowerCase()}`).join(", ")}. Say why it
                changed in your message.
              </p>
            ) : null}
          </fieldset>

          <fieldset className="border-t border-sand-2 pt-4">
            <legend className="float-left w-full text-sm font-semibold">Documents to ask for</legend>
            {needed.length ? (
              <div className="clear-both flex flex-col">
                {needed.map((d) => (
                  <label key={d.id} className="flex min-h-11 cursor-pointer items-start gap-3 py-2 text-sm">
                    <input
                      type="checkbox"
                      name="docs"
                      value={d.id}
                      checked={docs.has(d.id)}
                      onChange={(e) => {
                        const next = new Set(docs);
                        if (e.target.checked) next.add(d.id);
                        else next.delete(d.id);
                        setDocs(next);
                      }}
                      className="mt-0.5 size-5 shrink-0 accent-navy"
                    />
                    <span>
                      <span className="font-medium">{d.name}</span>
                      {d.hint ? <span className="block text-muted">{d.hint}</span> : null}
                    </span>
                  </label>
                ))}
                <div className="mt-2 max-w-60">
                  <Field label="Needed by">
                    <Input name="clientDue" type="date" value={due} min={todayIso} onChange={(e) => setDue(e.target.value)} />
                  </Field>
                </div>
              </div>
            ) : (
              <p className="clear-both text-sm text-muted">Nothing is outstanding on the documents checklist.</p>
            )}
          </fieldset>

          <div className="border-t border-sand-2 pt-4">
            <Field label="Message to the client" hint="Don't name funders. An update that does is blocked.">
              <TextArea name="message" value={message} onChange={(e) => setMessage(e.target.value)} maxLength={2000} required />
            </Field>
          </div>
        </Card>

        {newDeclines > 0 ? (
          <div className="rounded-xl border-2 border-gold bg-gold-tint p-5">
            <h2 className="text-base font-semibold">
              Held back: {newDeclines === 1 ? "a funder has" : `${newDeclines} funders have`} declined
            </h2>
            <p className="mt-1 text-sm">Phone the client before this appears in the portal. The funder&rsquo;s name stays internal either way.</p>
            <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold">
              <input
                type="checkbox"
                name="declineCalled"
                checked={called}
                onChange={(e) => setCalled(e.target.checked)}
                className="size-5 shrink-0 accent-navy"
              />
              I have phoned the client, include it in this update
            </label>
          </div>
        ) : null}
      </div>

      <section aria-label="Preview" className="flex min-w-0 flex-[1_1_320px] flex-col gap-3">
        <h2 className="text-base font-semibold">What the client will see</h2>
        <div className="overflow-hidden rounded-xl border border-line bg-white">
          <div className="bg-navy px-5 py-4 text-white">
            <div className="text-sm text-mist">{client}, {rand(amount)}</div>
            <div className="text-lg font-bold">{title || "Deal name"}</div>
          </div>
          <div className="flex flex-col gap-4 p-5 text-sm">
            <div>
              <div className="mb-1.5 text-muted">Who has the next step</div>
              <div className="grid grid-cols-3 gap-1.5 text-center">
                {HOLDERS.map((h) => (
                  <span key={h.id} className={`rounded-md px-1 py-2 ${h.id === holder ? "bg-navy font-semibold text-white" : "bg-sand text-muted"}`}>
                    {h.id === "client" ? "You" : h.label}
                  </span>
                ))}
              </div>
            </div>
            <div>
              <div className="text-muted">Stage {at + 1} of {CLIENT_STAGES.length}</div>
              <div className="text-lg font-bold">{stageLabel(stage)}</div>
            </div>
            {received + chosen.length > 0 ? (
              <div>
                <div className="text-muted">Documents, {received} of {received + chosen.length} received</div>
                {chosen.map((d) => <div key={d.id} className="mt-1 font-medium">{d.name}</div>)}
              </div>
            ) : null}
            <div className="border-t border-sand-2 pt-3">
              <p className="whitespace-pre-line break-words">{message || <span className="text-muted">Your message appears here.</span>}</p>
              {called ? <p className="mt-2">As we discussed by phone, one funder has declined.</p> : null}
            </div>
          </div>
        </div>
        <button
          type="submit"
          disabled={pending}
          className="h-12 rounded-lg bg-gold text-base font-bold text-ink disabled:opacity-60"
        >
          {pending ? "Publishing…" : "Publish to client"}
        </button>
        <p className="text-xs text-muted">Your name and the time are recorded. A published update can&rsquo;t be edited; publish a new one to correct it.</p>
        <FormMessage {...state} />
      </section>
    </form>
  );
}
