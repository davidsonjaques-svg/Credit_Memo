import { notFound } from "next/navigation";
import { Top } from "@/app/top";
import { STAGES, getDeal, headline, longDate, rand, shortDate, weekdayDate, type Deal } from "@/lib/deal";

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const deal = await getDeal(id);
  if (!deal) notFound();
  const { title, detail } = headline(deal);
  const lead = deal.leadName?.split(" ")[0];

  return (
    <>
      <Top>
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
          <div className="min-w-0 flex-[1_1_320px]">
            <div className="text-mist">{deal.clientName}</div>
            <h1 className="mt-1 text-[28px] leading-tight font-bold break-words sm:text-[40px]">{deal.title}</h1>
          </div>
          <dl className="flex flex-wrap gap-x-10 gap-y-3">
            <Fact label="Funding sought" value={rand(deal.amount)} />
            {deal.stageDates.payout && deal.stage !== "payout" ? <Fact label="Target payout" value={longDate(deal.stageDates.payout)} /> : null}
          </dl>
        </div>
      </Top>

      <main className="mx-auto flex w-full max-w-[1160px] flex-col gap-7 px-5 py-6 sm:px-6 sm:py-7">
        <section className="flex flex-wrap items-center justify-between gap-x-10 gap-y-5 rounded-xl bg-white p-5 sm:px-7 sm:py-6">
          <div className="min-w-0 flex-[1_1_380px] max-sm:basis-full">
            <h2 className="text-2xl leading-tight font-bold sm:text-[28px]">{title}</h2>
            <p className="mt-1.5 text-body">{detail}</p>
          </div>
          <Holder holder={deal.holder} />
        </section>

        <Timeline deal={deal} />

        <div className="flex flex-wrap items-start gap-7">
          {deal.docsTotal > 0 ? <Documents deal={deal} /> : null}
          <section className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 max-sm:basis-full">
            <h2 className="text-[21px] font-bold">Updates from ScaleForce</h2>
            {deal.updates.map((u, i) => (
              <article key={i}>
                <div className="text-[15px] text-muted">{[weekdayDate(u.at), u.by].filter(Boolean).join(", ")}</div>
                <p className="mt-0.5 break-words whitespace-pre-line">{u.message}</p>
                {u.declined ? <p className="mt-2">As we discussed by phone, one funder has declined.</p> : null}
              </article>
            ))}
            {deal.leadEmail && lead ? (
              <a
                href={`mailto:${deal.leadEmail}?subject=${encodeURIComponent(`${deal.clientName}: ${deal.title}`)}`}
                className="flex min-h-12 items-center self-start rounded-lg border-[1.5px] border-navy px-6 font-bold"
              >
                Email {lead}
              </a>
            ) : null}
          </section>
        </div>
      </main>
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[15px] text-mist">{label}</dt>
      <dd className="text-[21px] font-bold">{value}</dd>
    </div>
  );
}

function Holder({ holder }: { holder: Deal["holder"] }) {
  const all = [["client", "You"], ["scaleforce", "ScaleForce"], ["funder", "Funder"]] as const;
  return (
    <div className="min-w-0 flex-[0_1_400px] max-sm:basis-full">
      <div className="mb-1.5 text-[15px] text-muted">Who has the next step</div>
      <ul className="grid grid-cols-3 gap-1.5 text-center">
        {all.map(([id, label]) => (
          <li
            key={id}
            aria-current={id === holder ? "true" : undefined}
            className={`rounded-md px-1 py-2.5 ${id === holder ? "bg-navy font-bold text-white" : "bg-[#edf0f5] text-muted"}`}
          >
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Runs down the page on a phone and across it on a wide screen. */
function Timeline({ deal }: { deal: Deal }) {
  const current = STAGES.findIndex((s) => s.id === deal.stage);
  const finished = deal.stage === "payout";
  return (
    <section>
      <h2 className="mb-3.5 text-[21px] font-bold">Life of your deal</h2>
      <ol className="lg:grid lg:grid-cols-8">
        {STAGES.map((s, i) => {
          const done = i < current || (finished && i === current);
          const now = i === current && !finished;
          const date = deal.stageDates[s.id];
          return (
            <li key={s.id} aria-current={i === current ? "step" : undefined} className="grid min-h-11 grid-cols-[28px_1fr_auto] gap-x-3 lg:block lg:min-h-0">
              <div className="flex flex-col items-center lg:flex-row">
                <span
                  className={`flex size-7 shrink-0 items-center justify-center rounded-full ${
                    done ? "bg-navy" : now ? "border-8 border-gold bg-white" : "border-2 border-[#a9b4c6] bg-white"
                  }`}
                >
                  {done ? (
                    <svg width="14" height="14" viewBox="0 0 12 12" fill="none" stroke="#fff" strokeWidth="2" aria-hidden="true"><path d="M2 6.5 5 9l5-6" /></svg>
                  ) : null}
                </span>
                {i < STAGES.length - 1 ? (
                  <span className={`w-0.5 flex-1 lg:h-0.5 lg:w-auto ${i < current ? "bg-navy" : "bg-[#cdd5e1]"}`} />
                ) : null}
              </div>
              <div className={`leading-7 lg:mt-2.5 lg:pr-3 lg:leading-tight ${now ? "font-bold" : done ? "" : "text-body"}`}>
                {s.label}
                <span className="sr-only">{done ? ", done" : now ? ", in progress" : ", still to come"}</span>
              </div>
              <div className="text-[15px] leading-7 text-muted lg:leading-snug">{now ? "In progress" : date ? shortDate(date) : ""}</div>
            </li>
          );
        })}
      </ol>
      {!finished ? <p className="mt-2 text-[15px] text-muted">Dates still to come are targets, not commitments.</p> : null}
    </section>
  );
}

function Documents({ deal }: { deal: Deal }) {
  return (
    <section className="min-w-0 flex-[999_1_540px] rounded-xl bg-white p-5 max-sm:basis-full sm:px-7 sm:py-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-5">
        <h2 className="text-[21px] font-bold">Documents</h2>
        <span className="text-body">{deal.docsReceived} of {deal.docsTotal} received</span>
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-line" aria-hidden="true">
        <div className="h-full bg-navy" style={{ width: `${(deal.docsReceived / deal.docsTotal) * 100}%` }} />
      </div>
      {deal.documents.length ? (
        <>
          <ul className="mt-2">
            {deal.documents.map((d) => (
              <li key={d.name} className="border-b border-[#e3e8ef] py-3.5">
                <h3 className="text-lg font-bold">{d.name}</h3>
                {d.hint ? <p className="text-body">{d.hint}</p> : null}
              </li>
            ))}
          </ul>
          <p className="mt-3.5 text-body">
            {deal.clientDue ? `Needed by ${weekdayDate(deal.clientDue)}. ` : ""}Please send these the way you normally do. You can&rsquo;t upload files here.
          </p>
        </>
      ) : (
        <p className="mt-3.5 text-body">We have everything we asked for.</p>
      )}
    </section>
  );
}
