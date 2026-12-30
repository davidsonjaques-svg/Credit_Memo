import Link from "next/link";
import { Top } from "./top";

export default function NotFound() {
  return (
    <>
      <Top><h1 className="text-3xl font-bold">We can&rsquo;t show that page</h1></Top>
      <main className="mx-auto w-full max-w-[1160px] px-5 py-7 sm:px-6">
        <p>The deal isn&rsquo;t shared with the email you signed in with, or the address is wrong.</p>
        <Link href="/" className="mt-3 inline-flex min-h-11 items-center font-bold underline underline-offset-2">See your deals</Link>
      </main>
    </>
  );
}
