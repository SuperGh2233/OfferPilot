import { parseCookieHeader, stringFromBase64URL } from "@supabase/ssr";
import { isRecord } from "../validation";

/** This scope controls client cache reuse. Server routes still authenticate every request. */
export function trainingSessionScope(cookieHeader: string, supabaseUrl: string | undefined): string | null {
  if (!supabaseUrl) return null;

  try {
    // Match the default Supabase storage key used by the server client.
    const name = `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
    const cookies = new Map(parseCookieHeader(cookieHeader).map((cookie) => [cookie.name, cookie.value]));
    let value = cookies.get(name) ?? "";
    if (!value) {
      for (let index = 0; cookies.has(`${name}.${index}`); index++) {
        value += cookies.get(`${name}.${index}`);
      }
    }
    if (!value) return null;

    const session: unknown = JSON.parse(value.startsWith("base64-") ? stringFromBase64URL(value.slice(7)) : value);
    if (!isRecord(session) || typeof session.access_token !== "string") return null;
    const payload = session.access_token.split(".")[1];
    if (!payload) return null;

    const claims: unknown = JSON.parse(stringFromBase64URL(payload));
    return isRecord(claims) && typeof claims.sub === "string" && claims.sub &&
      typeof claims.session_id === "string" && claims.session_id
      ? `${claims.sub}:${claims.session_id}`
      : null;
  } catch {
    // Missing or incomplete cookie data disables shared caching.
    return null;
  }
}

export function browserTrainingSessionScope() {
  return typeof document === "undefined"
    ? null
    : trainingSessionScope(document.cookie, process.env.NEXT_PUBLIC_SUPABASE_URL);
}
