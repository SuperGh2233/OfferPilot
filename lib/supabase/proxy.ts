import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { loginDestination, loginPath } from "@/lib/supabase/auth-feedback";
import { getSupabaseEnv, isLocalDemoMode } from "@/lib/supabase/env";
import { createResilientFetch } from "@/lib/supabase/resilient-fetch";
import type { Database } from "@/types/database";

const PUBLIC_PATHS = new Set(["/login", "/auth/confirm", "/auth/error"]);
const resilientFetch = createResilientFetch();

export async function updateSession(request: NextRequest) {
  if (isLocalDemoMode()) {
    return NextResponse.next({ request });
  }

  const { url, publishableKey } = getSupabaseEnv();
  let response = NextResponse.next({ request });
  const supabase = createServerClient<Database>(url, publishableKey, {
    global: { fetch: resilientFetch },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet) => {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
      },
    },
  });

  const { data } = await supabase.auth.getClaims();
  const isPublic = PUBLIC_PATHS.has(request.nextUrl.pathname);

  if (!data?.claims && !isPublic) {
    return NextResponse.redirect(new URL(loginPath(request.nextUrl.pathname), request.url));
  }

  if (data?.claims && request.nextUrl.pathname === "/login") {
    const destination = loginDestination(request.nextUrl.searchParams.get("next"));
    const redirect = NextResponse.redirect(new URL(destination, request.url));
    for (const cookie of response.cookies.getAll()) redirect.cookies.set(cookie);
    return redirect;
  }

  return response;
}
