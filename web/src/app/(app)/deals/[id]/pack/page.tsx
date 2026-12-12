import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { NotLinked } from "@/components/not-linked";
import { PackView } from "@/components/pack/pack-view";
import { Skeleton } from "@/components/ui";
import { getChecklist, getDeal, getFunders, getMember } from "@/lib/data";
import { rand } from "@/lib/format";
import { docCode } from "@/lib/match";

export default function PackPage({ params }: PageProps<"/deals/[id]/pack">) {
  return (
    <Suspense fallback={<Skeleton className="h-[900px]" />}>
      <Pack params={params} />
    </Suspense>
  );
}

async function Pack({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { email, member } = await getMember();
  if (!member) return <NotLinked email={email} />;
  const [result, checklist, funders] = await Promise.all([getDeal(id), getChecklist(id), getFunders()]);
  if (!result) notFound();
  const { deal } = result;
  const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date());

  return (
    <>
      <div className="no-print flex flex-col gap-1">
        <div className="text-[13px] text-muted">
          <Link href="/" className="underline-offset-2 hover:underline">Pipeline</Link> /{" "}
          <Link href={`/deals/${id}`} className="font-mono underline-offset-2 hover:underline">{deal.dealRef}</Link> / Verification pack
        </div>
        <h1 className="text-[26px] font-bold leading-tight tracking-tight">{deal.client}</h1>
      </div>
      {!checklist.ready || !checklist.items.length ? (
        <p className="rounded-xl border border-line bg-white p-5 text-sm">
          {checklist.ready ? "Start the documents checklist on the deal file first." : "Run supabase/checklist.sql in Supabase first."}{" "}
          <Link href={`/deals/${id}`} className="underline underline-offset-2">Back to the deal</Link>
        </p>
      ) : (
        <PackView
          dealId={id}
          dealRef={deal.dealRef}
          client={deal.client}
          product={deal.product}
          amount={rand(deal.fundingRequired)}
          items={checklist.items}
          documents={checklist.documents.map((d) => ({ id: d.id, fileName: d.fileName, storagePath: d.storagePath }))}
          checkers={checklist.checkers}
          lenders={funders.map((f) => ({
            id: f.id,
            name: f.name,
            route: f.route,
            docCodes: f.requiredDocs.map(docCode).filter((c): c is NonNullable<typeof c> => c !== null),
          }))}
          initialLender={deal.funderId}
          todayIso={todayIso}
          preparedBy={member.fullName}
          canEdit={member.role !== "viewer"}
        />
      )}
    </>
  );
}
