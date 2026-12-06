import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  verifyOtp: vi.fn(),
  writeCookie: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: (destination: string) => { throw new Error(`Redirect to ${destination}`); },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ set: mocks.writeCookie }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: {
    signInWithPassword: mocks.signIn,
    signUp: mocks.signUp,
    verifyOtp: mocks.verifyOtp,
  } }),
}));

import { GET as confirm } from "../app/auth/confirm/route";
import { signIn, signUp } from "../app/login/actions";
import { CONFIRM_PATH, REVIEW_CONFIRM_COOKIE } from "../lib/supabase/auth-feedback";

function loginForm(next: string) {
  const form = new FormData();
  form.set("email", "student@example.com");
  form.set("password", "fixture-password");
  form.set("next", next);
  return form;
}

beforeEach(() => { vi.resetAllMocks(); });

describe("review entry through authentication", () => {
  it("returns a signed-in reviewer to the deck and keeps rejected logins at that entry", async () => {
    mocks.signIn.mockResolvedValueOnce({ error: null });
    await expect(signIn(loginForm("/review"))).rejects.toThrow("Redirect to /review");

    mocks.signIn.mockResolvedValueOnce({ error: { message: "Invalid login credentials" } });
    await expect(signIn(loginForm("/review"))).rejects.toThrow("Redirect to /login?next=%2Freview&error=");

    mocks.signIn.mockResolvedValueOnce({ error: null });
    await expect(signIn(loginForm("//other.test"))).rejects.toThrow("Redirect to /dashboard");
  });

  it("preserves the review entry through email confirmation in the same browser", async () => {
    mocks.signUp.mockResolvedValueOnce({ data: { session: null }, error: null });
    await expect(signUp(loginForm("/review"))).rejects.toThrow("Redirect to /login?next=%2Freview&message=");
    expect(mocks.writeCookie).toHaveBeenCalledWith(REVIEW_CONFIRM_COOKIE, "/review", expect.objectContaining({
      path: CONFIRM_PATH, httpOnly: true, sameSite: "lax",
    }));

    mocks.verifyOtp.mockResolvedValueOnce({ error: null });
    const request = new NextRequest(`https://offerpilot.test${CONFIRM_PATH}?token_hash=fixture&type=email`, {
      headers: { cookie: `${REVIEW_CONFIRM_COOKIE}=/review` },
    });
    const response = await confirm(request);
    expect(response.headers.get("location")).toBe("https://offerpilot.test/review");
    expect(response.cookies.get(REVIEW_CONFIRM_COOKIE)?.expires).toEqual(new Date(0));
  });
});
