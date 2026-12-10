import type { EmailOtpType } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";

import { CONFIRM_PATH, REVIEW_CONFIRM_COOKIE, loginDestination } from "@/lib/supabase/auth-feedback";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type") as EmailOtpType | null;
  const code = request.nextUrl.searchParams.get("code");
  const supabase = await createClient();

  const result =
    tokenHash && type
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      : code
        ? await supabase.auth.exchangeCodeForSession(code)
        : { error: new Error("Missing confirmation token") };

  const returnPath = loginDestination(request.cookies.get(REVIEW_CONFIRM_COOKIE)?.value);
  const errorPath = returnPath === "/review" ? "/auth/error?next=%2Freview" : "/auth/error";
  const response = NextResponse.redirect(new URL(result.error ? errorPath : returnPath, request.url));
  // Preserve the expiry when Next.js merges the Supabase session cookies into this response.
  response.cookies.set(REVIEW_CONFIRM_COOKIE, "", { path: CONFIRM_PATH, expires: new Date(0) });
  return response;
}
