import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  analyzeJavaCode: vi.fn(),
}));

vi.mock("../lib/supabase/server", () => ({
  createClient: async () => ({ rpc: mocks.rpc }),
}));

vi.mock("../lib/ai/openai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/ai/openai")>()),
  analyzeJavaCode: mocks.analyzeJavaCode,
}));

import { POST as analyzeCode } from "../app/api/ai/analyze-code/route";
import { POST as interviewFollowUp } from "../app/api/ai/interview-followup/route";
import { knowledgeQuestions } from "../lib/knowledge/catalog";
import {
  aiDailyRequestLimit,
  AiQuotaUnavailableError,
  consumeAiQuota,
  DEFAULT_AI_DAILY_REQUEST_LIMIT,
  resetLocalAiQuota,
} from "../lib/ai/quota";

function demoMode() {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("LOCAL_DEMO_MODE", "true");
}

function cloudMode() {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("LOCAL_DEMO_MODE", "false");
}

const analyzeRequest = (headers: Record<string, string> = {}) => new Request("http://localhost/api/ai/analyze-code", {
  method: "POST",
  headers: { "Content-Type": "application/json", ...headers },
  body: JSON.stringify({ problemId: "1", code: "class Solution {}" }),
});

describe("AI daily quota", () => {
  beforeEach(() => {
    resetLocalAiQuota();
    vi.clearAllMocks();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("parses the configured limit and falls back to the default for invalid values", () => {
    expect(aiDailyRequestLimit({})).toBe(DEFAULT_AI_DAILY_REQUEST_LIMIT);
    expect(aiDailyRequestLimit({ AI_DAILY_REQUEST_LIMIT: "5" })).toBe(5);
    expect(aiDailyRequestLimit({ AI_DAILY_REQUEST_LIMIT: "0" })).toBe(0);
    for (const invalid of ["-1", "abc", "1.5", "100000"]) {
      expect(aiDailyRequestLimit({ AI_DAILY_REQUEST_LIMIT: invalid })).toBe(DEFAULT_AI_DAILY_REQUEST_LIMIT);
    }
  });

  it("counts local demo usage per user and Shanghai day", async () => {
    demoMode();
    const day = new Date("2026-12-06T04:00:00.000Z");
    await expect(consumeAiQuota("a", 2, day)).resolves.toEqual({ allowed: true, remaining: 1 });
    await expect(consumeAiQuota("a", 2, day)).resolves.toEqual({ allowed: true, remaining: 0 });
    await expect(consumeAiQuota("a", 2, day)).resolves.toEqual({ allowed: false, limit: 2 });
    await expect(consumeAiQuota("b", 2, day)).resolves.toEqual({ allowed: true, remaining: 1 });
    await expect(consumeAiQuota("a", 2, new Date("2026-12-06T17:00:00.000Z"))).resolves.toEqual({ allowed: true, remaining: 1 });
  });

  it("uses the atomic RPC in cloud mode and fails closed on outages", async () => {
    cloudMode();
    mocks.rpc.mockResolvedValueOnce({ data: 4, error: null });
    await expect(consumeAiQuota("user", 5)).resolves.toEqual({ allowed: true, remaining: 4 });
    expect(mocks.rpc).toHaveBeenCalledWith("consume_ai_quota", { p_limit: 5 });

    mocks.rpc.mockResolvedValueOnce({ data: -1, error: null });
    await expect(consumeAiQuota("user", 5)).resolves.toEqual({ allowed: false, limit: 5 });

    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202", message: "missing" } });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(consumeAiQuota("user", 5)).resolves.toEqual({ allowed: true, remaining: 5 });

    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "57014", message: "timeout" } });
    await expect(consumeAiQuota("user", 5)).rejects.toBeInstanceOf(AiQuotaUnavailableError);
  });

  it("returns 429 after the server-funded allowance and never counts personal keys", async () => {
    demoMode();
    vi.stubEnv("OPENAI_API_KEY", "server-key");
    vi.stubEnv("AI_DAILY_REQUEST_LIMIT", "1");
    mocks.analyzeJavaCode.mockResolvedValue({ summary: "ok" });

    expect((await analyzeCode(analyzeRequest())).status).toBe(200);
    const limited = await analyzeCode(analyzeRequest());
    expect(limited.status).toBe(429);
    expect((await limited.json()).error).toContain("今日 1 次免费 AI 已用完");

    const personal = await analyzeCode(analyzeRequest({
      "X-OfferPilot-AI-Key": "sk-personal",
      "X-OfferPilot-AI-User": "demo",
    }));
    expect(personal.status).toBe(200);
    expect(mocks.analyzeJavaCode).toHaveBeenCalledTimes(2);
  });

  it("disables server AI when the limit is zero", async () => {
    demoMode();
    vi.stubEnv("OPENAI_API_KEY", "server-key");
    vi.stubEnv("AI_DAILY_REQUEST_LIMIT", "0");
    const response = await analyzeCode(analyzeRequest());
    expect(response.status).toBe(503);
    expect(mocks.analyzeJavaCode).not.toHaveBeenCalled();
  });

  it("keeps interview follow-ups usable with the deterministic fallback when over quota", async () => {
    demoMode();
    vi.stubEnv("OPENAI_API_KEY", "server-key");
    vi.stubEnv("AI_DAILY_REQUEST_LIMIT", "0");
    const question = knowledgeQuestions.find((item) => item.keyPoints.length > 0)!;
    const response = await interviewFollowUp(new Request("http://localhost/api/ai/interview-followup", {
      method: "POST",
      body: JSON.stringify({ questionId: question.id, answerText: "我的回答" }),
    }));
    expect(response.status).toBe(200);
    expect((await response.json()).followUp).toBeTruthy();
  });
});
