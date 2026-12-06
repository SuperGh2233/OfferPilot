import { analyzeJavaCode } from "@/lib/ai/openai";
import { personalAiEnv } from "@/lib/ai/request-settings";
import { getAlgorithmProblem } from "@/lib/algorithm/catalog";
import { jsonError } from "@/lib/validation";

import { aiFailureResponse, readJsonObject, resolveAiScope, serverAiQuotaResponse } from "../_shared";

export async function POST(request: Request) {
  const scope = await resolveAiScope("请先登录后再使用 AI 分析。");
  if (!scope.ok) return scope.response;

  const body = await readJsonObject(request);
  if (!body.ok) return body.response;
  const { problemId, code } = body.value;
  if (typeof problemId !== "string" || typeof code !== "string" || !code.trim()) {
    return jsonError("请选择有效题目并粘贴非空 Java 代码。", 400);
  }
  if (code.length > 20_000) return jsonError("Java 代码不能超过 20000 个字符。", 400);

  const problem = getAlgorithmProblem(problemId);
  if (!problem) return jsonError("未找到对应的 Hot 100 题目。", 400);

  const personal = personalAiEnv(request, scope.value);
  if (personal.error) return personal.error;
  const quotaResponse = await serverAiQuotaResponse(scope.value, personal.env);
  if (quotaResponse) return quotaResponse;

  try {
    const analysis = await analyzeJavaCode({
      problemId,
      title: `${problem.title} / ${problem.titleEn}`,
      difficulty: problem.difficulty,
      tags: problem.tags,
      code,
    }, { env: personal.env });
    return Response.json({ analysis });
  } catch (error) {
    return aiFailureResponse(error, "AI 分析");
  }
}
