"use client";

import { zipSync } from "fflate";
import { useState } from "react";
import { PackSentForm } from "@/components/forms/checklist-forms";
import { GROUP_LABEL, GROUPS, STATUS_LABEL, isIn, placementCheck, type ChecklistItem, type LenderRules } from "@/lib/checklist";
import { createBrowserSupabase } from "@/lib/supabase/client";

type Doc = { id: string; fileName: string; storagePath: string };
type Lender = LenderRules & { id: string };

const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const shortDate = (iso: string) =>
  new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg" });
const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim();

export function PackView({
  dealId,
  dealRef,
  client,
  product,
  amount,
  items,
  documents,
  checkers,
  lenders,
  initialLender,
  todayIso,
  preparedBy,
  canEdit,
}: {
  dealId: string;
  dealRef: string;
  client: string;
  product: string | null;
  amount: string;
  items: ChecklistItem[];
  documents: Doc[];
  checkers: Record<string, string>;
  lenders: Lender[];
  initialLender: string | null;
  todayIso: string;
  preparedBy: string;
  canEdit: boolean;
}) {
  const [lenderId, setLenderId] = useState(initialLender ?? "");
  const [zipping, setZipping] = useState<string | null>(null);
  const [zipError, setZipError] = useState<string | null>(null);
  const lender = lenders.find((l) => l.id === lenderId) ?? null;
  const check = placementCheck(items, lender);
  const neededIds = new Set(check.needed.map((i) => i.id));
  const shown = lender?.route === "fast_track" ? items.filter((i) => neededIds.has(i.id)) : items;
  const fileOf = new Map(documents.map((d) => [d.id, d]));
  const packFiles = shown.flatMap((i, n) =>
    i.documentIds
      .map((id) => fileOf.get(id))
      .filter((d): d is Doc => Boolean(d))
      .map((d) => ({ item: i, n, doc: d })),
  );

  async function downloadZip() {
    setZipError(null);
    setZipping("Preparing…");
    try {
      const supabase = createBrowserSupabase();
      const out: Record<string, Uint8Array> = {};
      let k = 0;
      for (const f of packFiles) {
        k += 1;
        setZipping(`Adding ${k} of ${packFiles.length}…`);
        const { data, error } = await supabase.storage.from("deal-documents").download(f.doc.storagePath);
        if (error || !data) throw new Error(`Couldn't fetch ${f.doc.fileName}`);
        const name = `${String(f.n + 1).padStart(2, "0")} ${safe(f.item.label)}${f.item.periodLabel ? ` - ${safe(f.item.periodLabel)}` : ""} - ${safe(f.doc.fileName)}`;
        out[out[name] ? `${k} ${name}` : name] = new Uint8Array(await data.arrayBuffer());
      }
      const index = [
        "Document,Period,Status,Received,Checked by,Files,Note",
        ...shown.map((i) =>
          [i.label, i.periodLabel, STATUS_LABEL[i.status], i.receivedOn ?? "", i.checkedBy ? checkers[i.checkedBy] ?? "" : "", i.documentIds.length, i.status === "na" ? `Not applicable: ${i.naReason}` : i.note ?? ""]
            .map((v) => `"${String(v).replace(/"/g, '""')}"`)
            .join(","),
        ),
      ].join("\n");
      out["00 Documents index.csv"] = new TextEncoder().encode(index);
      setZipping("Compressing…");
      const zipped = zipSync(out, { level: 0 }); // PDFs are already compressed
      const blob = new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${safe(client)} - verification pack${lender ? ` - ${safe(lender.name)}` : ""} - ${todayIso}.zip`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      setZipError(e instanceof Error ? e.message : String(e));
    } finally {
      setZipping(null);
    }
  }

  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="scroll-x min-w-0 flex-[999_1_760px] rounded-xl bg-sand-2 py-6 print:bg-transparent print:p-0">
        <article className="pack-doc">
          <header className="dr-letterhead">
            <div>
              <div className="dr-brand">
                SCALEFORCE <span>CAPITAL</span>
              </div>
              <div className="dr-tagline">Specialist Capital Advisory</div>
            </div>
            <div className="dr-right">
              <div>Verification pack</div>
              <div>Private &amp; Confidential</div>
            </div>
          </header>
          <h1 className="dr-title">Documents verification pack: {client}</h1>
          <dl className="pack-meta">
            <div>
              <dt>Prepared for</dt>
              <dd>{lender?.name ?? "–"}</dd>
            </div>
            <div>
              <dt>Deal</dt>
              <dd>
                {dealRef}
                {product ? ` · ${product}` : ""}
              </dd>
            </div>
            <div>
              <dt>Amount</dt>
              <dd>{amount}</dd>
            </div>
            <div>
              <dt>Date</dt>
              <dd>{longDate(todayIso)}</dd>
            </div>
          </dl>
          <p className={check.ready ? "pack-status pack-ok" : "pack-status pack-warn"}>
            {check.ready
              ? `Complete: all ${check.needed.length} required documents are in.`
              : `${check.done} of ${check.needed.length} required documents are in; ${check.outstanding.length} outstanding.`}
          </p>
          {GROUPS.filter((g) => shown.some((i) => i.group === g)).map((g) => (
            <section key={g}>
              <h2 className="dr-h">{GROUP_LABEL[g]}</h2>
              <table className="dr-table">
                <thead>
                  <tr>
                    <th style={{ width: "32%" }}>Document</th>
                    <th style={{ width: "13%" }}>Status</th>
                    <th style={{ width: "13%" }}>Received</th>
                    <th style={{ width: "13%" }}>Checked by</th>
                    <th style={{ width: "29%" }}>Notes and files</th>
                  </tr>
                </thead>
                <tbody>
                  {shown
                    .filter((i) => i.group === g)
                    .map((i) => (
                      <tr key={i.id}>
                        <td>
                          <strong>{i.label}</strong>
                          {i.periodLabel ? <div>{i.periodLabel}</div> : null}
                          {i.monthsRequired ? (
                            <div className="pack-muted">
                              {i.monthsReceived.length} of {i.monthsRequired} months
                            </div>
                          ) : null}
                        </td>
                        <td className={isIn(i) ? (i.status === "na" ? "" : "dr-ok") : "dr-bad"}>{STATUS_LABEL[i.status]}</td>
                        <td>{i.receivedOn ? shortDate(i.receivedOn) : "–"}</td>
                        <td>{i.checkedBy ? checkers[i.checkedBy] ?? "–" : "–"}</td>
                        <td>
                          {i.status === "na" ? <div>Not applicable: {i.naReason}</div> : null}
                          {i.note ? <div>{i.note}</div> : null}
                          {i.documentIds.map((id) => fileOf.get(id)).filter(Boolean).map((d) => (
                            <div key={d!.id} className="pack-muted">
                              {d!.fileName}
                            </div>
                          ))}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </section>
          ))}
          <p className="dr-foot">
            Prepared by {preparedBy}, ScaleForce Capital. Documents as provided by the client and checked by ScaleForce Capital for completeness, not audited.
          </p>
        </article>
      </div>

      <aside className="no-print sticky top-4 flex min-w-0 flex-[1_1_300px] flex-col gap-4">
        <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-5">
          <h2 className="text-base font-semibold">Verification pack</h2>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Lender
            <select value={lenderId} onChange={(e) => setLenderId(e.target.value)} className="h-11 rounded-lg border border-line bg-white px-3 text-base font-normal">
              <option value="">Any bank or structured lender</option>
              {lenders.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                  {l.route === "fast_track" ? " (fast track)" : ""}
                </option>
              ))}
            </select>
          </label>
          <p className="text-xs text-muted">{check.basis}.</p>
          {!check.ready && check.outstanding.length ? (
            <div className="rounded-lg bg-warn-tint px-3 py-2 text-sm text-warn">
              Outstanding: {check.outstanding.map((i) => (i.periodLabel ? `${i.label} (${i.periodLabel})` : i.label)).join("; ")}
            </div>
          ) : null}
          <button type="button" onClick={() => window.print()} className="h-11 rounded-lg bg-navy px-4 text-sm font-semibold text-white">
            Download cover page (PDF)
          </button>
          <button
            type="button"
            onClick={() => void downloadZip()}
            disabled={zipping !== null || !packFiles.length}
            className="h-11 rounded-lg border border-line px-4 text-sm font-semibold disabled:opacity-50"
          >
            {zipping ?? `Download documents (${packFiles.length} ${packFiles.length === 1 ? "file" : "files"}, zip)`}
          </button>
          {zipError ? <p className="text-sm text-bad">{zipError}</p> : null}
          <p className="text-xs text-muted">
            The zip is built in your browser from the deal&rsquo;s files, numbered in checklist order, with an index. Add the approved Transaction Summary PDF when you send it.
          </p>
        </div>
        {canEdit ? (
          <div className="flex flex-col gap-3 rounded-xl border border-line bg-white p-5">
            <h2 className="text-base font-semibold">Record it as sent</h2>
            <PackSentForm dealId={dealId} lenders={lenders.map((l) => ({ id: l.id, name: l.name }))} lender={lenderId || null} files={packFiles.length} />
            <p className="text-xs text-muted">Adds a submission to the lender on the deal, so it shows in the funder pipeline and dashboard.</p>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
