import {
  AiConfigurationError,
  AiGatewayError,
  AiInvalidResponseError,
  AiTimeoutError,
} from "@/lib/ai/openai";
import { isLocalDemoMode } from "@/lib/supabase/env";
import { isRecord, jsonError } from "@/lib/validation";

type Result<T> = { ok: true; value: T } | { ok: false; response: Response };

const AUTH_UNAVAILABLE = "身份验证服务暂时不可用，请稍后重试。";

/** Resolves the per-user AI scope ("demo" locally); never logs raw auth errors. */
export async function resolveAiScope(loginMessage: string): Promise<Result<string>> {
  if (isLocalDemoMode()) return { ok: true, value: "demo" };
  try {
    const { createClient } = await import("@/lib/supabase/server");
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    if (!data?.claims) return { ok: false, response: jsonError(loginMessage, 401) };
    if (typeof data.claims.sub !== "string") return { ok: false, response: jsonError(AUTH_UNAVAILABLE, 503) };
    return { ok: true, value: data.claims.sub };
  } catch (error) {
    console.error("AI authentication failed", { errorType: error instanceof Error ? error.name : "unknown" });
    return { ok: false, response: jsonError(AUTH_UNAVAILABLE, 503) };
  }
}

/** Parses a JSON object body, optionally rejecting payloads over `maxChars` with 413. */
export async function readJsonObject(
  request: Request,
  maxChars?: number,
): Promise<Result<Record<string, unknown>>> {
  let body: unknown;
  try {
    const raw = await request.text();
    if (maxChars !== undefined && raw.length > maxChars) {
      return { ok: false, response: jsonError("请求内容太长。", 413) };
    }
    body = JSON.parse(raw);
  } catch {
    return { ok: false, response: jsonError("请求内容不是有效 JSON。", 400) };
  }
  return isRecord(body) ? { ok: true, value: body } : { ok: false, response: jsonError("请求内容无效。", 400) };
}

/** Maps AI client failures to user-visible responses for a named feature. */
export function aiFailureResponse(error: unknown, feature: string) {
  if (error instanceof AiConfigurationError) {
    return jsonError(`${feature}尚未配置，请在设置中填写个人 API Key，或配置服务器默认密钥。`, 503);
  }
  if (error instanceof AiTimeoutError) return jsonError(`${feature}超时，请稍后重试。`, 504);
  if (error instanceof AiInvalidResponseError) return jsonError(`${feature}返回内容无效，请重试。`, 502);
  if (error instanceof AiGatewayError) return jsonError("AI 服务暂时不可用，请稍后重试。", 502);
  return jsonError(`${feature}失败，请稍后重试。`, 500);
}
