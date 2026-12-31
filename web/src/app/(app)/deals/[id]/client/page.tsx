import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { NotLinked } from "@/components/not-linked";
import { AccessCard } from "@/components/portal/access-card";
import { PublishForm } from "@/components/portal/publish-form";
import { Card, Skeleton } from "@/components/ui";
import { getChecklist, getClientPortal, getCommercials, getDeal, getMember } from "@/lib/data";
import { day } from "@/lib/format";
import { knownDates, neededDoc, receivedCount, stageLabel, stillNeeded, suggestStage } from "@/lib/portal";

export default function ClientViewPage({ params }: PageProps<"/deals/[id]/client">) {
  return (
    <Suspense fallback={<Skeleton className="h-[900px]" />}>
      <ClientView params={params} />
    </Suspense>
  );
}

async function ClientView({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { email, member } = await getMember();
  if (!member) return <NotLinked email={email} />;
  const [result, portal, checklist, commercials] = await Promise.all([
    getDeal(id),
    getClientPortal(id),
    getChecklist(id),
    getCommercials(id),
  ]);
  if (!result) notFound();
  const { deal } = result;
  const last = portal.updates[0] ?? null;
  const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date());

  const needed = stillNeeded(checklist.items).map((i) => ({ id: i.id, ...neededDoc(i, todayIso) }));
  const stage = suggestStage(deal.stage, deal.outcome, commercials.submissions);
  const declined = commercials.submissions.filter((s) => s.status === "Declined").length;
  const told = portal.updates.filter((u) => u.declineShown).length;

  return (
    <>
      <div className="flex flex-col gap-1">
        <div className="text-[13px] text-muted">
          <Link href="/" className="underline-offset-2 hover:underline">Pipeline</Link> /{" "}
          <Link href={`/deals/${id}`} className="font-mono underline-offset-2 hover:underline">{deal.dealRef}</Link> / Client view
        </div>
        <h1 className="text-[26px] font-bold leading-tight tracking-tight">{deal.client}</h1>
        <p className="text-sm text-muted">
          {last
            ? `Last published ${day(last.publishedAt)}${last.publishedBy ? ` by ${last.publishedBy}` : ""}. The client sees nothing new until you publish.`
            : "Nothing published yet. The client sees nothing until you publish."}
        </p>
      </div>
      {!portal.ready ? (
        <Card><p className="text-sm">Run <code>supabase/client_portal.sql</code> in Supabase first.</p></Card>
      ) : (
        <>
          {member.role === "viewer" ? (
            <Card><p className="text-sm">Viewers can&rsquo;t publish to clients.</p></Card>
          ) : (
            <>
              <PublishForm
                dealId={id}
                client={deal.client}
                amount={deal.fundingRequired}
                internalStage={deal.stage}
                draft={{
                  title: last?.title ?? deal.dealName,
                  stage,
                  dates: { ...last?.stageDates, ...knownDates(commercials.mandate?.signedOn ?? null, portal.history) },
                  holder: stage === "submitted" ? "funder" : needed.length ? "client" : "scaleforce",
                  clientDue: last?.clientDue && last.clientDue >= todayIso ? last.clientDue : "",
                }}
                last={last}
                needed={needed}
                received={receivedCount(checklist.items)}
                newDeclines={Math.max(0, declined - told)}
                todayIso={todayIso}
              />
              <AccessCard dealId={id} contacts={portal.contacts} />
            </>
          )}
          {portal.updates.length ? (
            <Card>
              <h2 className="text-base font-semibold">Published so far</h2>
              <ol className="mt-2 flex flex-col">
                {portal.updates.map((u) => (
                  <li key={u.version} className="border-t border-sand-2 py-3 text-sm">
                    <div className="text-muted">
                      {day(u.publishedAt)}, {u.publishedBy ?? "team"}, {stageLabel(u.stage)}
                    </div>
                    <p className="mt-1 whitespace-pre-line break-words">{u.message}</p>
                    {u.declineShown ? <p className="mt-1 text-muted">Included a funder&rsquo;s decline, after a call.</p> : null}
                  </li>
                ))}
              </ol>
            </Card>
          ) : null}
        </>
      )}
    </>
  );
}
