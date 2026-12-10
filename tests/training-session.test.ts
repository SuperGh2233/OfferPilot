import { stringToBase64URL } from "@supabase/ssr";
import { describe, expect, it } from "vitest";

import { trainingSessionScope } from "../lib/supabase/training-session";

const url = "https://offerpilot.supabase.co";
const name = "sb-offerpilot-auth-token";

function sessionCookie(sub: string, sessionId: string, iat = 1) {
  const payload = stringToBase64URL(JSON.stringify({ sub, session_id: sessionId, iat }));
  return `base64-${stringToBase64URL(JSON.stringify({ access_token: `header.${payload}.signature` }))}`;
}

describe("training snapshot session scope", () => {
  it("keeps the scope across refreshes of the same session", () => {
    expect(trainingSessionScope(`${name}=${sessionCookie("user-a", "login-a", 1)}`, url)).toBe("user-a:login-a");
    expect(trainingSessionScope(`${name}=${sessionCookie("user-a", "login-a", 2)}`, url)).toBe("user-a:login-a");
  });

  it("separates different accounts and separate logins of the same account", () => {
    expect(trainingSessionScope(`${name}=${sessionCookie("user-b", "login-b")}`, url)).toBe("user-b:login-b");
    expect(trainingSessionScope(`${name}=${sessionCookie("user-a", "login-c")}`, url)).toBe("user-a:login-c");
  });

  it("reads chunked cookies and ignores unrelated project cookies", () => {
    const value = sessionCookie("user-a", "login-a");
    const chunks = `${name}.1=${value.slice(28)}; ${name}.0=${value.slice(0, 28)}`;
    expect(trainingSessionScope(`sb-other-auth-token=${sessionCookie("user-b", "login-b")}; ${chunks}`, url)).toBe("user-a:login-a");
  });

  it("disables shared caching without a readable session", () => {
    expect(trainingSessionScope("", url)).toBeNull();
    expect(trainingSessionScope(`${name}=invalid`, url)).toBeNull();
    expect(trainingSessionScope(`${name}.1=${sessionCookie("user-a", "login-a")}`, url)).toBeNull();
    expect(trainingSessionScope(`${name}=${sessionCookie("user-a", "login-a")}`, undefined)).toBeNull();
  });
});
