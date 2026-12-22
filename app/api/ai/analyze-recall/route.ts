import { analyzeKnowledgeRecall } from "@/lib/ai/knowledge-recall-analysis";
import { personalAiEnv } from "@/lib/ai/request-settings";
import { getKnowledgeQuestion } from "@/lib/knowledge/catalog";
import { jsonError } from "@/lib/validation";

import { aiFailureResponse, readJsonObject, resolveAiScope, serverAiQuotaResponse } from "../_shared";

export async function POST(request: Request) {
  const scope = await resolveAiScope("请先登录后再使用 AI 复核。");
  if (!scope.ok) return scope.response;

  const body = await readJsonObject(request);
  if (!body.ok) return body.response;
  const { questionId, answerText } = body.value;
  if (typeof questionId !== "string" || typeof answerText !== "string" || !answerText.trim()) {
    return jsonError("请选择有效题目并填写回忆内容。", 400);
  }
  if (answerText.length > 5_000) return jsonError("回忆内容不能超过 5000 个字符。", 400);

  const question = getKnowledgeQuestion(questionId);
  if (!question || question.keyPoints.length === 0) return jsonError("未找到可分析的八股题目。", 400);

  const personal = personalAiEnv(request, scope.value);
  if (personal.error) return personal.error;
  const quotaResponse = await serverAiQuotaResponse(scope.value, personal.env);
  if (quotaResponse) return quotaResponse;

  try {
    const analysis = await analyzeKnowledgeRecall({
      questionId,
      question: question.question,
      answerText,
      keyPoints: question.keyPoints,
    }, { env: personal.env });
    return Response.json({ analysis });
  } catch (error) {
    return aiFailureResponse(error, "AI 复核");
  }
}
