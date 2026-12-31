"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="mx-auto w-full max-w-xl px-5 py-16">
      <h1 className="text-2xl font-bold">This page didn&rsquo;t load</h1>
      <p className="mt-2 text-body">Nothing has happened to your deal. Try again in a moment.</p>
      <button type="button" onClick={reset} className="mt-5 h-12 rounded-lg bg-gold px-6 text-lg font-bold">Try again</button>
    </main>
  );
}
