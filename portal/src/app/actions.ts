"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { step: "email" | "code"; email: string; error: string | null; sentAt?: number };

/** One form, two steps: ask for the email, then for the code sent to it. */
export async function login(prev: LoginState, f: FormData): Promise<LoginState> {
  const intent = String(f.get("intent") ?? "");
  if (intent === "restart") return { step: "email", email: prev.email, error: null };

  const supabase = await createClient();

  if (intent === "code") {
    const token = String(f.get("code") ?? "").replace(/\s/g, "");
    if (!/^\d{6,10}$/.test(token)) return { ...prev, error: "Type the code from the email, numbers only." };
    const { error } = await supabase.auth.verifyOtp({ email: prev.email, token, type: "email" });
    if (error) return { ...prev, error: "That code didn't work or has expired. Check it, or send a new one." };
    redirect("/");
  }

  const email = (intent === "resend" ? prev.email : String(f.get("email") ?? "")).trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { step: "email", email, error: "Check your email address." };

  // Never creates a login: the ScaleForce team does that
  const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  if (error?.status === 429) {
    return { step: prev.step, email, error: "A code was sent a moment ago. Wait a minute, then try again." };
  }
  if (error && (!error.status || error.status >= 500)) {
    return { step: prev.step, email, error: "We couldn't send a code just now. Try again in a few minutes." };
  }
  // Same answer whether or not the address is known, so the page can't be used to find out who our clients are
  return { step: "code", email, error: null, sentAt: Date.now() };
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
