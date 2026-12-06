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
  return { id: user.id, signIn, ...(await signIn()) };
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
  await route("/review", a);
  await route("/review", null, null, 307);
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
    const record = await (await route(knowledge, a, body)).json();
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
