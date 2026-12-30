import Link from "next/link";
import { signOut } from "./actions";
import { Brand } from "./brand";

export function Top({ children }: { children: React.ReactNode }) {
  return (
    <header className="bg-navy text-white">
      <div className="mx-auto flex max-w-[1160px] flex-col gap-6 px-5 pt-3 pb-7 sm:gap-8 sm:px-6 sm:pt-4 sm:pb-9">
        <div className="flex items-center justify-between gap-3">
          <Link href="/" className="flex min-h-11 items-center"><Brand /></Link>
          <form action={signOut}><button type="submit" className="min-h-11 text-base text-mist hover:text-white">Sign out</button></form>
        </div>
        {children}
      </div>
    </header>
  );
}
