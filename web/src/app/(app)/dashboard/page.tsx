import { Suspense } from "react";
import { DashboardView } from "@/components/dashboard/view";
import { NotLinked } from "@/components/not-linked";
import { Skeleton } from "@/components/ui";
import { getDashboardSource, getMember } from "@/lib/data";

export default function DashboardPage() {
  return (
    <Suspense fallback={<Skeleton className="h-[900px]" />}>
      <Dashboard />
    </Suspense>
  );
}

async function Dashboard() {
  const { email, member } = await getMember();
  if (!member) return <NotLinked email={email} />;
  const source = await getDashboardSource();
  const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Johannesburg" }).format(new Date());
  return <DashboardView source={source} todayIso={todayIso} />;
}
