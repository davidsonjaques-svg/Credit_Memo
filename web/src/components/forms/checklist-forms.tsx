"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState, useTransition } from "react";
import {
  addSurety,
  linkDocument,
  markAllRequested,
  markPackSent,
  removeItem,
  saveItemNote,
  setItemStatus,
  startChecklist,
  toggleMonth,
  unlinkDocument,
} from "@/app/actions/checklist";
import type { FormState } from "@/app/actions/deals";
import { registerDocument } from "@/app/actions/fact-sheet";
import { Pill } from "@/components/ui";
import {
  CHECK_STATUSES,
  GROUP_LABEL,
  STATUS_LABEL,
  STATUS_TONE,
  expectedMonths,
  isIn,
  monthShort,
  type ChecklistItem,
} from "@/lib/checklist";
import { createBrowserSupabase } from "@/lib/supabase/client";
import { FormMessage, Input, Submit } from "./fields";

const initial: FormState = { error: null, ok: null };
const small = "h-9 rounded-md border border-line bg-white px-2.5 text-sm";
const shortDate = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString(
    "en-GB",
    { day: "numeric", month: "short", timeZone: "Africa/Johannesburg" },
  );

export function StartChecklistForm({
  dealId,
  suggested,
  present = [],
}: {
  dealId: string;
  suggested: string[];
  present?: string[];
}) {
  const [state, action] = useActionState(startChecklist, initial);
  const options = (Object.keys(GROUP_LABEL) as string[]).filter(
    (g) => !present.includes(g),
  );
  if (!options.length) return null;
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="dealId" value={dealId} />
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {options.map((g) => (
          <label key={g} className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="groups"
              value={g}
              defaultChecked={suggested.includes(g)}
              disabled={g === "standard" && !present.length}
              className="h-4 w-4 accent-[#0a1628]"
            />
            {GROUP_LABEL[g]}
          </label>
        ))}
        {!present.length ? (
          <input type="hidden" name="groups" value="standard" />
        ) : null}
      </div>
      <FormMessage error={state.error} ok={state.ok} />
      <div>
        <Submit pendingText="Adding…">
          {present.length ? "Add these documents" : "Start checklist"}
        </Submit>
      </div>
    </form>
  );
}

export function ChecklistTools({
  dealId,
  outstandingText,
  outstanding,
}: {
  dealId: string;
  outstandingText: string;
  outstanding: number;
}) {
  const [state, action] = useActionState(markAllRequested, initial);
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!outstanding}
          onClick={async () => {
            await navigator.clipboard.writeText(outstandingText);
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
          }}
          className={`${small} font-semibold disabled:opacity-50`}
        >
          {copied ? "Copied" : "Copy outstanding list for the client"}
        </button>
        <form action={action}>
          <input type="hidden" name="dealId" value={dealId} />
          <button type="submit" className={`${small} font-semibold`}>
            Mark outstanding as requested today
          </button>
        </form>
      </div>
      <FormMessage error={state.error} ok={state.ok} />
    </div>
  );
}

export function AddSuretyForm({ dealId }: { dealId: string }) {
  const [state, action] = useActionState(addSurety, initial);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="dealId" value={dealId} />
      <Input
        name="name"
        placeholder="Surety's name"
        className="!h-9 max-w-[220px] text-sm"
        key={state.ok ?? "s"}
      />
      <button type="submit" className={`${small} font-semibold`}>
        + Add surety
      </button>
      {state.error ? (
        <span className="text-xs text-bad">{state.error}</span>
      ) : null}
    </form>
  );
}

async function sha256(file: File) {
  const buf = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(buf), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** One checklist line: status, months, files and note. */
export function ChecklistRow({
  item,
  dealId,
  orgId,
  documents,
  checkerName,
  todayIso,
  canEdit,
}: {
  item: ChecklistItem;
  dealId: string;
  orgId: string;
  documents: { id: string; fileName: string }[];
  checkerName: string | null;
  todayIso: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [statusState, setStatusState] = useState<FormState>(initial);
  const [saving, startSaving] = useTransition();
  const [monthState, monthAction] = useActionState(toggleMonth, initial);
  const [noteState, noteAction] = useActionState(saveItemNote, initial);
  const [unlinkState, unlinkAction] = useActionState(unlinkDocument, initial);
  const [removeState, removeAction] = useActionState(removeItem, initial);
  // The status select is saved directly, not through a form action: React resets a
  // form after its action runs, which snapped the select back to its first option.
  const [pending, setPending] = useState<string>(item.status);
  const [seenStatus, setSeenStatus] = useState<string>(item.status);
  const [naReason, setNaReason] = useState("");
  if (seenStatus !== item.status) {
    setSeenStatus(item.status);
    setPending(item.status);
  }
  const [busy, setBusy] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  function saveStatus(status: string, reason = "") {
    const f = new FormData();
    f.set("dealId", dealId);
    f.set("id", item.id);
    f.set("status", status);
    if (reason) f.set("naReason", reason);
    startSaving(async () => {
      const res = await setItemStatus(initial, f);
      setStatusState(res);
      if (res.error) setPending(item.status);
      else router.refresh();
    });
  }

  const files = item.documentIds
    .map((id) => documents.find((d) => d.id === id))
    .filter((d): d is { id: string; fileName: string } => Boolean(d));
  const linkable = documents.filter((d) => !item.documentIds.includes(d.id));
  const months = item.monthsRequired
    ? [
        ...new Set([
          ...expectedMonths(item.monthsRequired, todayIso),
          ...item.monthsReceived,
        ]),
      ].sort()
    : [];
  const error =
    statusState.error ||
    monthState.error ||
    noteState.error ||
    unlinkState.error ||
    removeState.error ||
    fileError;

  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    setFileError(null);
    const supabase = createBrowserSupabase();
    try {
      for (const file of Array.from(list)) {
        if (file.size > 25 * 1024 * 1024)
          throw new Error(`${file.name} is over 25 MB.`);
        const hash = await sha256(file);
        const safe = file.name.replace(/[^A-Za-z0-9._-]+/g, "_");
        const path = `${orgId}/${dealId}/${hash.slice(0, 12)}_${safe}`;
        const { error: upErr } = await supabase.storage
          .from("deal-documents")
          .upload(path, file, {
            upsert: true,
            contentType: file.type || undefined,
          });
        if (upErr)
          throw new Error(`Couldn't upload ${file.name}: ${upErr.message}`);
        const reg = await registerDocument(dealId, {
          path,
          fileName: file.name,
          docType: item.docType,
          sha256: hash,
        });
        if (reg.error || !reg.id)
          throw new Error(reg.error ?? "Couldn't list the file.");
        const linked = await linkDocument(item.id, dealId, reg.id);
        if (linked.error) throw new Error(linked.error);
      }
      router.refresh();
    } catch (e) {
      setFileError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 border-t border-sand-2 py-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col">
          <span className="text-sm font-semibold">
            {item.label}
            {item.periodLabel ? (
              <span className="font-normal text-slate">
                {" "}
                · {item.periodLabel}
              </span>
            ) : null}
          </span>
          {item.hint ? (
            <span className="text-xs text-muted">{item.hint}</span>
          ) : null}
          <span className="text-xs text-muted">
            {[
              item.requestedOn
                ? `Requested ${shortDate(item.requestedOn)}`
                : null,
              item.receivedOn ? `Received ${shortDate(item.receivedOn)}` : null,
              item.checkedAt
                ? `Checked ${shortDate(item.checkedAt)}${checkerName ? ` by ${checkerName}` : ""}`
                : null,
              item.status === "na" && item.naReason
                ? `Not applicable: ${item.naReason}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            <select
              name="status"
              aria-label={`Status of ${item.label}${item.periodLabel ? `, ${item.periodLabel}` : ""}`}
              value={pending}
              disabled={saving}
              onChange={(e) => {
                const next = e.target.value;
                setPending(next);
                if (next !== "na") saveStatus(next);
              }}
              className={`${small} font-semibold`}
            >
              {CHECK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>
            {pending === "na" && item.status !== "na" ? (
              <>
                <Input
                  name="naReason"
                  value={naReason}
                  onChange={(e) => setNaReason(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && naReason.trim()) {
                      e.preventDefault();
                      saveStatus("na", naReason.trim());
                    }
                  }}
                  placeholder="Why it doesn't apply"
                  className="!h-9 max-w-[220px] text-sm"
                />
                <button
                  type="button"
                  disabled={saving || !naReason.trim()}
                  onClick={() => saveStatus("na", naReason.trim())}
                  className={`${small} bg-navy font-semibold text-white disabled:opacity-50`}
                >
                  Save
                </button>
              </>
            ) : null}
            {saving ? (
              <span className="text-xs text-muted">Saving…</span>
            ) : null}
          </div>
        ) : (
          <Pill tone={STATUS_TONE[item.status]}>
            {STATUS_LABEL[item.status]}
          </Pill>
        )}
      </div>

      {months.length ? (
        <form
          action={monthAction}
          className="flex flex-wrap items-center gap-1.5"
        >
          <input type="hidden" name="dealId" value={dealId} />
          <input type="hidden" name="id" value={item.id} />
          <span className="mr-1 text-xs text-muted">
            {item.monthsReceived.length} of {item.monthsRequired} months:
          </span>
          {months.map((m) => {
            const got = item.monthsReceived.includes(m);
            return (
              <button
                key={m}
                type="submit"
                name="month"
                value={m}
                disabled={!canEdit}
                aria-pressed={got}
                className={`h-8 rounded-md px-2 text-xs font-semibold ${got ? "bg-ok text-white" : "border border-line bg-white text-slate"}`}
              >
                {got ? "✓ " : ""}
                {monthShort(m)}
              </button>
            );
          })}
        </form>
      ) : null}

      {files.length ? (
        <ul className="flex flex-wrap gap-1.5">
          {files.map((d) => (
            <li
              key={d.id}
              className="flex items-center gap-1 rounded-md bg-sand px-2 py-1 text-xs"
            >
              <span className="max-w-[240px] truncate">{d.fileName}</span>
              {canEdit ? (
                <form action={unlinkAction}>
                  <input type="hidden" name="dealId" value={dealId} />
                  <input type="hidden" name="id" value={item.id} />
                  <input type="hidden" name="documentId" value={d.id} />
                  <button
                    type="submit"
                    aria-label={`Remove ${d.fileName} from this item`}
                    className="px-1 text-muted"
                  >
                    ×
                  </button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {canEdit ? (
        <details open={!isIn(item)} className="group">
          <summary className="cursor-pointer text-xs font-semibold text-slate">
            Files and note
          </summary>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label
              className={`${small} flex cursor-pointer items-center font-semibold ${busy ? "pointer-events-none opacity-60" : ""}`}
            >
              {busy ? "Uploading…" : "Upload file"}
              <input
                type="file"
                multiple
                className="sr-only"
                onChange={(e) => {
                  void upload(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>
            {linkable.length ? (
              <select
                aria-label="Link a file already on the deal"
                value=""
                onChange={async (e) => {
                  if (!e.target.value) return;
                  const res = await linkDocument(
                    item.id,
                    dealId,
                    e.target.value,
                  );
                  if (res.error) setFileError(res.error);
                  else router.refresh();
                }}
                className={`${small} max-w-[260px]`}
              >
                <option value="">Link a file already on the deal…</option>
                {linkable.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.fileName}
                  </option>
                ))}
              </select>
            ) : null}
            <details className="text-sm">
              <summary className="cursor-pointer text-xs font-semibold text-slate">
                {item.note ? "Edit note" : "Add note"}
              </summary>
              <form
                action={noteAction}
                className="mt-2 flex flex-wrap items-center gap-2"
              >
                <input type="hidden" name="dealId" value={dealId} />
                <input type="hidden" name="id" value={item.id} />
                {item.templateCode === "surety_bs" ? (
                  <Input
                    name="periodLabel"
                    defaultValue={item.periodLabel}
                    aria-label="Surety"
                    className="!h-9 max-w-[200px] text-sm"
                  />
                ) : null}
                <Input
                  name="note"
                  defaultValue={item.note ?? ""}
                  placeholder="FY2025 still in draft; final expected 15 Jan"
                  className="!h-9 min-w-[260px] flex-1 text-sm"
                />
                <button type="submit" className={`${small} font-semibold`}>
                  Save
                </button>
              </form>
            </details>
            {item.templateCode === "surety_bs" &&
            item.periodLabel !== "Surety 1" ? (
              <form action={removeAction}>
                <input type="hidden" name="dealId" value={dealId} />
                <input type="hidden" name="id" value={item.id} />
                <button
                  type="submit"
                  className="text-xs text-muted underline underline-offset-2"
                >
                  Remove surety
                </button>
              </form>
            ) : null}
          </div>
        </details>
      ) : null}
      {item.note ? (
        <p className="text-xs text-slate">Note: {item.note}</p>
      ) : null}
      {error ? <p className="text-xs text-bad">{error}</p> : null}
    </li>
  );
}

/** Marks the verification pack as sent to a lender (a submission on the deal). */
export function PackSentForm({
  dealId,
  lenders,
  lender,
  files,
}: {
  dealId: string;
  lenders: { id: string; name: string }[];
  lender: string | null;
  files: number;
}) {
  const [state, action] = useActionState(markPackSent, initial);
  return (
    <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="dealId" value={dealId} />
      <input type="hidden" name="files" value={files} />
      <label className="flex flex-col gap-1 text-sm font-medium">
        Sent to
        <select
          name="funderId"
          defaultValue={lender ?? ""}
          className="h-11 rounded-lg border border-line bg-white px-3 text-base font-normal"
        >
          <option value="">Choose the lender</option>
          {lenders.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        On
        <Input
          name="sentOn"
          type="date"
          defaultValue={new Intl.DateTimeFormat("en-CA", {
            timeZone: "Africa/Johannesburg",
          }).format(new Date())}
        />
      </label>
      <Submit pendingText="Saving…">Mark pack as sent</Submit>
      <FormMessage error={state.error} ok={state.ok} />
    </form>
  );
}
