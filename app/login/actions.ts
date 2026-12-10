"use server";

import { redirect } from "next/navigation";
import { cookies } from "next/headers";

import { CONFIRM_PATH, REVIEW_CONFIRM_COOKIE, loginDestination, loginFeedbackUrl } from "@/lib/supabase/auth-feedback";
import { isLocalDemoMode } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

function credentials(formData: FormData, destination: string) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!email.includes("@") || password.length < 8) {
    redirect(loginFeedbackUrl("error", "请输入有效邮箱和至少八位密码", destination));
  }

  return { email, password };
}

export async function signIn(formData: FormData) {
  const destination = loginDestination(formData.get("next"));
  if (isLocalDemoMode()) redirect(destination);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(credentials(formData, destination));

  if (error) {
    redirect(loginFeedbackUrl("error", error.message, destination));
  }

  redirect(destination);
}

export async function signUp(formData: FormData) {
  const destination = loginDestination(formData.get("next"));
  if (isLocalDemoMode()) redirect(destination);

  const supabase = await createClient();
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const { data, error } = await supabase.auth.signUp({
    ...credentials(formData, destination),
    options: { emailRedirectTo: `${siteUrl}${CONFIRM_PATH}` },
  });

  if (error) {
    redirect(loginFeedbackUrl("error", error.message, destination));
  }

  if (data.session) {
    redirect(destination);
  }

  const cookieStore = await cookies();
  cookieStore.set(REVIEW_CONFIRM_COOKIE, destination, {
    path: CONFIRM_PATH,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: destination === "/review" ? 60 * 60 : 0,
  });
  redirect(loginFeedbackUrl("message", "注册成功，请检查邮箱完成验证", destination));
}
