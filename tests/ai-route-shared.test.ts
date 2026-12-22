import { afterEach, describe, expect, it, vi } from "vitest";

import { aiFailureResponse, readJsonObject, resolveAiScope } from "../app/api/ai/_shared";
import {
  AiConfigurationError,
  AiGatewayError,
  AiInvalidResponseError,
  AiTimeoutError,
} from "../lib/ai/openai";

const post = (body: string) => new Request("http://localhost/api/ai/x", { method: "POST", body });

describe("AI route shared helpers", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("parses only JSON objects and enforces the optional size limit", async () => {
    await expect(readJsonObject(post("{\"a\":1}"))).resolves.toEqual({ ok: true, value: { a: 1 } });
    for (const [body, status] of [["{", 400], ["[]", 400], ["null", 400]] as const) {
      const result = await readJsonObject(post(body));
      expect(result.ok ? 200 : result.response.status).toBe(status);
    }
    const tooLong = await readJsonObject(post(JSON.stringify({ a: "x".repeat(20) })), 10);
    expect(tooLong.ok ? 200 : tooLong.response.status).toBe(413);
  });

  it("maps each AI failure class to a stable status and feature-specific message", async () => {
    const cases = [
      [new AiConfigurationError(), 503, "理解教练尚未配置"],
      [new AiTimeoutError(), 504, "理解教练超时"],
      [new AiInvalidResponseError(), 502, "理解教练返回内容无效"],
      [new AiGatewayError(), 502, "AI 服务暂时不可用"],
      [new Error("boom"), 500, "理解教练失败"],
    ] as const;
    for (const [error, status, prefix] of cases) {
      const response = aiFailureResponse(error, "理解教练");
      expect(response.status).toBe(status);
      expect((await response.json()).error.startsWith(prefix)).toBe(true);
    }
  });

  it("uses the shared demo scope in local demo mode", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("LOCAL_DEMO_MODE", "true");
    await expect(resolveAiScope("login")).resolves.toEqual({ ok: true, value: "demo" });
  });
});
