"use client";

import { useActionState } from "react";
import { login } from "../actions";

const field = "h-12 w-full rounded-lg border border-[#8794aa] bg-white px-3 text-lg";
const main = "h-12 rounded-lg bg-gold text-lg font-bold text-ink disabled:opacity-60";
const quiet = "min-h-11 text-base font-bold underline underline-offset-2 disabled:opacity-60";

export function LoginForm() {
  const [state, action, pending] = useActionState(login, { step: "email", email: "", error: null });

  if (state.step === "email") {
    return (
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="intent" value="email" />
        <h1 className="text-2xl font-bold">See where your deal stands</h1>
        <label className="flex flex-col gap-1.5 font-bold">
          Your email
          <input key={state.email} name="email" type="email" autoComplete="email" defaultValue={state.email} required className={`${field} font-normal`} />
        </label>
        {state.error ? <p role="alert" className="text-bad">{state.error}</p> : null}
        <button type="submit" disabled={pending} className={main}>{pending ? "Sending…" : "Email me a code"}</button>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <form action={action} className="flex flex-col gap-4">
        <input type="hidden" name="intent" value="code" />
        <h1 className="text-2xl font-bold">Check your email</h1>
        <p className="break-words text-body">
          If {state.email} has access, we have sent it a code. If nothing arrives, check your spam folder or ask your deal lead.
        </p>
        <label className="flex flex-col gap-1.5 font-bold">
          Code
          <input name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={12} required autoFocus className={`${field} font-normal tracking-[0.2em]`} />
        </label>
        {state.error ? <p role="alert" className="text-bad">{state.error}</p> : null}
        <button type="submit" disabled={pending} className={main}>{pending ? "Checking…" : "Sign in"}</button>
      </form>
      <form action={action} className="flex flex-wrap gap-x-6">
        <button type="submit" name="intent" value="resend" disabled={pending} className={quiet}>Send a new code</button>
        <button type="submit" name="intent" value="restart" disabled={pending} className={quiet}>Use another email</button>
      </form>
    </div>
  );
}
