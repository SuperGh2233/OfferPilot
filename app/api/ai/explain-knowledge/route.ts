import { explainKnowledge } from "@/lib/ai/knowledge-understanding";
import { personalAiEnv } from "@/lib/ai/request-settings";
import { getKnowledgeQuestion } from "@/lib/knowledge/catalog";
import { jsonError } from "@/lib/validation";

import { aiFailureResponse, readJsonObject, resolveAiScope, serverAiQuotaResponse } from "../_shared";

const ALLOWED_KEYS = new Set(["questionId", "confusionText"]);

export async function POST(request: Request) {
  const scope = await resolveAiScope("请先登录后再使用理解教练。");
  if (!scope.ok) return scope.response;

  const body = await readJsonObject(request);
  if (!body.ok) return body.response;
  if (Object.keys(body.value).some((key) => !ALLOWED_KEYS.has(key))) return jsonError("请求内容无效。", 400);
  const { questionId, confusionText } = body.value;
  if (typeof questionId !== "string" || (confusionText !== undefined && typeof confusionText !== "string")) {
    return jsonError("请求内容无效。", 400);
  }
  if (typeof confusionText === "string" && confusionText.length > 500) return jsonError("疑问不能超过 500 个字符。", 400);

  const question = getKnowledgeQuestion(questionId);
  if (!question || question.answerStatus !== "available" || (!question.shortAnswer.trim() && !question.interviewAnswer.trim())) {
    return jsonError("未找到可解释的八股题目。", 400);
  }

  const personal = personalAiEnv(request, scope.value);
  if (personal.error) return personal.error;
  const quotaResponse = await serverAiQuotaResponse(scope.value, personal.env);
  if (quotaResponse) return quotaResponse;

  try {
    const explanation = await explainKnowledge({
      questionId,
      question: question.question,
      shortAnswer: question.shortAnswer,
      interviewAnswer: question.interviewAnswer,
      keyPoints: question.keyPoints,
      confusionText,
    }, { env: personal.env });
    return Response.json({ explanation });
  } catch (error) {
    if (error instanceof RangeError) return jsonError("题目内容无法用于理解教练。", 400);
    return aiFailureResponse(error, "理解教练");
  }
}
