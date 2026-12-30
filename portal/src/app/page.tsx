import Link from "next/link";
import { redirect } from "next/navigation";
import { STAGES, getDeals, longDate } from "@/lib/deal";
import { Top } from "./top";

export default async function Home() {
  const deals = await getDeals();
  if (deals.length === 1) redirect(`/deals/${deals[0].id}`);

  return (
    <>
      <Top><h1 className="text-3xl font-bold sm:text-4xl">Your deals</h1></Top>
      <main className="mx-auto flex w-full max-w-[1160px] flex-col gap-4 px-5 py-7 sm:px-6">
        {deals.length === 0 ? (
          <div className="rounded-xl bg-white p-6">
            <h2 className="text-xl font-bold">Nothing to show yet</h2>
            <p className="mt-1 text-body">Your deal lead hasn&rsquo;t published an update for this email address. Please contact them if you expected to see one.</p>
          </div>
        ) : (
          deals.map((d) => (
            <Link key={d.id} href={`/deals/${d.id}`} className="rounded-xl bg-white p-6 hover:bg-white/70">
              <span className="block text-body">{d.client_name}</span>
              <span className="block text-xl font-bold">{d.title}</span>
              <span className="block text-body">{STAGES.find((s) => s.id === d.stage)?.label}, updated {longDate(d.published_at)}</span>
            </Link>
          ))
        )}
      </main>
    </>
  );
}
