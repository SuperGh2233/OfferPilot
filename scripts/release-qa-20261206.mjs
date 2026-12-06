import assert from "node:assert/strict";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const base = process.env.NEXT_PUBLIC_SITE_URL;
assert.equal(new URL(url).hostname, "127.0.0.1");
assert.equal(new URL(base).hostname, "127.0.0.1");
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const anonymous = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const created = [];

function success(result, label) {
  assert.equal(result.error, null, `${label}: ${result.error?.message}`);
  return result.data;
}

async function account() {
  const suffix = crypto.randomUUID();
  const credentials = { email: `offerpilot-${suffix}@example.com`, password: `Qa123!${suffix}` };
  const { user } = success(await admin.auth.admin.createUser({
    ...credentials, email_confirm: true,
  }), "Fixture account creation");
  created.push(user.id);

  async function signIn() {
    const cookies = new Map();
    const client = createServerClient(url, key, {
      cookies: {
        getAll() {
          return Array.from(cookies, ([name, value]) => ({ name, value }));
        },
        setAll(records) {
          for (const { name, value } of records) {
            if (value) cookies.set(name, value);
            else cookies.delete(name);
          }
        },
      },
    });
    success(await client.auth.signInWithPassword(credentials), "Supabase password sign-in");
    return {
      client,
      cookie: () => Array.from(cookies, ([name, value]) => `${name}=${value}`).join("; "),
    };
  }
  return { id: user.id, email: credentials.email, signIn, signInFromReview: (html) => reviewFormSignIn(html, credentials), ...(await signIn()) };
}

async function route(path, session, body, status = 200) {
  const response = await fetch(`${base}${path}`, {
    redirect: "manual",
    method: body ? "POST" : "GET",
    headers: {
      ...(session ? { Cookie: session.cookie() } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  assert.equal(response.status, status, `${path}: expected ${status}, got ${response.status}`);
  return response;
}

function location(response) {
  return new URL(response.headers.get("location"), base);
}

function sessionFrom(response) {
  const cookies = response.headers.getSetCookie().map((value) => value.split(";", 1)[0]);
  assert.ok(cookies.some((cookie) => cookie.startsWith("sb-")), "App issued Supabase cookies");
  return { cookie: () => cookies.join("; ") };
}

async function reviewFormSignIn(html, credentials) {
  const button = Array.from(html.matchAll(/<button\b([^>]*)>([^<]*)<\/button>/g)).find((match) => match[2].trim() === "登录");
  const action = button?.[1].match(/\bname="(\$ACTION_ID_[^"]+)"/)?.[1];
  assert.ok(action, "Review login has a server action");
  const submit = (password) => {
    const body = new FormData();
    body.set(action, "");
    body.set("next", "/review");
    body.set("email", credentials.email);
    body.set("password", password);
    return fetch(`${base}/login?next=%2Freview`, { method: "POST", redirect: "manual", headers: { Origin: base }, body });
  };
  const wrong = await submit("invalid-fixture-password");
  assert.equal(wrong.status, 303, "Rejected sign-in is a redirect");
  assert.equal(location(wrong).pathname, "/login");
  assert.equal(location(wrong).searchParams.get("next"), "/review");
  assert.ok(location(wrong).searchParams.has("error"));
  const right = await submit(credentials.password);
  assert.equal(right.status, 303, "Successful sign-in is a redirect");
  assert.equal(location(right).pathname, "/review");
  return sessionFrom(right);
}

try {
  const [a, b] = await Promise.all([account(), account()]);
  async function reserve(session, limit) {
    return success(await session.client.rpc("consume_ai_quota", { p_limit: limit }), "Quota reservation");
  }
  assert.equal(await reserve(a, 0), -1);
  assert.deepEqual(success(await a.client.from("ai_daily_usage").select("request_count"), "Unchanged zero-limit usage"), []);
  const concurrent = await Promise.all(Array.from({ length: 40 }, () => reserve(a, 30)));
  assert.deepEqual(concurrent.filter(n => n >= 0).sort((x, y) => x - y), Array.from({ length: 30 }, (_, i) => i));
  assert.equal(concurrent.filter(n => n === -1).length, 10);
  assert.equal(await reserve(b, 30), 29);
  for (const [session, request_count] of [[a, 30], [b, 1]]) {
    assert.deepEqual(success(await session.client.from("ai_daily_usage").select("user_id,request_count"), "Own quota row only"), [{ user_id: session.id, request_count }]);
  }
  assert.ok((await anonymous.rpc("consume_ai_quota", { p_limit: 30 })).error);
  assert.equal((await a.client.from("ai_daily_usage").update({ request_count: 0 }).eq("user_id", a.id)).error?.code, "42501");
  console.log("Supabase quota: 40 concurrent calls, exactly 30 reserved, authenticated RLS and write denial passed.");

  const [problem, question] = await Promise.all([
    admin.from("algorithm_problems").select("leetcode_id").limit(1).single().then(result => success(result, "Algorithm fixture")),
    admin.from("knowledge_questions").select("id,key_points").eq("is_core_6weeks", true).limit(1).single().then(result => success(result, "Knowledge fixture")),
  ]);
  await Promise.all([
    route("/api/training/snapshot", a),
    route("/api/training/snapshot", a),
  ]);
  const unauthenticated = await route("/review", null, null, 307);
  assert.equal(location(unauthenticated).pathname, "/login");
  assert.equal(location(unauthenticated).searchParams.get("next"), "/review");
  const login = await (await route("/login?next=%2Freview")).text();
  assert.match(login, /登录后开始八股复习/);
  assert.match(login, /name="next" value="\/review"/);
  const webSession = await a.signInFromReview(login);
  assert.match(await (await route("/review", webSession)).text(), /八股复习/);
  assert.match(await (await route("/dashboard", webSession)).text(), /training-hero/);
  assert.equal(location(await route("/login?next=%2Freview", webSession, null, 307)).pathname, "/review");

  const { properties } = success(await admin.auth.admin.generateLink({ type: "magiclink", email: b.email }), "Review email token");
  const confirmQuery = new URLSearchParams({ type: properties.verification_type, token_hash: properties.hashed_token });
  const confirm = await route(`/auth/confirm?${confirmQuery}`, { cookie: () => "offerpilot-review-after-confirm=/review" }, null, 307);
  assert.equal(location(confirm).pathname, "/review");
  assert.ok(confirm.headers.getSetCookie().some((cookie) => cookie.startsWith("offerpilot-review-after-confirm=;") && /Expires=Thu, 01 Jan 1970 00:00:00 GMT/i.test(cookie)));
  await route("/review", sessionFrom(confirm));
  console.log("Review entry: protected redirect, rejected password retry, app sign-in, existing login and same-browser email confirmation passed.");
  for (const path of ["/manifest.webmanifest", "/pwa-icon/192", "/pwa-icon/512", "/apple-icon"]) await route(path);
  const deck = await (await route(`/api/knowledge/cards?ids=${question.id}`)).json();
  assert.equal(deck.cards[0].id, question.id);

  const algorithm = "/api/training/algorithm";
  const problemId = String(problem.leetcode_id);
  const start = await (await route(algorithm, a, { action: "start", problemId })).json();
  assert.equal(start.mutation.kind, "algorithm_start");
  const complete = await (await route(algorithm, a, {
    action: "complete", problemId, attemptId: start.mutation.attempt.id,
    finishedAt: new Date().toISOString(), result: "first_ac", independence: "independent", waCount: 0, mistakeTags: [],
  })).json();
  assert.equal(complete.mutation.kind, "algorithm_complete");

  const knowledge = "/api/training/knowledge";
  const questionId = question.id;
  await route(knowledge, b, { attemptId: crypto.randomUUID(), questionId, mode: "recall", answerText: "test" }, 400);
  const attemptIds = [crypto.randomUUID(), crypto.randomUUID()];
  for (const body of [
    { attemptId: attemptIds[0], questionId, mode: "learn", selfRating: 2 },
    { attemptId: attemptIds[1], questionId, mode: "recall", answerText: question.key_points.join("。") },
  ]) {
    const record = await (await route(knowledge, webSession, body)).json();
    assert.equal(record.mutation.kind, "knowledge_record");
  }
  success(await a.client.auth.signOut(), "Sign out");
  const relogged = await a.signIn();
  await route("/api/training/snapshot", relogged);
  const rows = success(await relogged.client.from("knowledge_attempts").select("id").in("id", attemptIds), "Persisted Recall/Learn after re-login");
  assert.equal(rows.length, 2);
  const other = success(await b.client.from("knowledge_attempts").select("id").in("id", attemptIds), "Attempt isolation");
  assert.deepEqual(other, []);
  const savedAlgorithm = success(await relogged.client.from("algorithm_attempts").select("id,finished_at").eq("id", start.mutation.attempt.id).single(), "Persisted algorithm after re-login");
  assert.ok(savedAlgorithm.finished_at);
  console.log("Production-build app: authenticated snapshots and /review, install assets, algorithm completion, Learn/Recall, refresh/re-login persistence, second-user isolation passed.");
} finally {
  for (const id of created) await admin.auth.admin.deleteUser(id);
}
