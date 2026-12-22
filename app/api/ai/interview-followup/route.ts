import { personalAiEnv } from "@/lib/ai/request-settings";
import {
  fallbackInterviewFollowUp,
  generateInterviewFollowUp,
  type InterviewCoachInput,
} from "@/lib/interview/ai-coach";
import { createInterviewCoachCompletion } from "@/lib/interview/ai-coach-server";
import { getKnowledgeQuestion } from "@/lib/knowledge/catalog";
import { matchKnowledgeKeyPoints } from "@/lib/knowledge/match";
import { jsonError } from "@/lib/validation";

import { readJsonObject, resolveAiScope, serverAiQuotaResponse } from "../_shared";

function isPriorFollowUps(value: unknown): value is string[] | undefined {
  return value === undefined || (
    Array.isArray(value)
    && value.length <= 3
    && value.every((item) => typeof item === "string" && item.trim().length > 0 && item.length <= 1_000)
  );
}

export async function POST(request: Request) {
  const scope = await resolveAiScope("请先登录后使用模拟面试追问。");
  if (!scope.ok) return scope.response;

  const body = await readJsonObject(request, 12_000);
  if (!body.ok) return body.response;
  const { questionId, answerText, priorFollowUps } = body.value;
  if (
    typeof questionId !== "string"
    || typeof answerText !== "string"
    || !answerText.trim()
    || answerText.length > 5_000
    || !isPriorFollowUps(priorFollowUps)
  ) {
    return jsonError("题目、答案或历史追问不符合要求。", 400);
  }

  const question = getKnowledgeQuestion(questionId);
  if (!question || question.keyPoints.length === 0) {
    return jsonError("未找到可追问的题目。", 400);
  }

  const match = matchKnowledgeKeyPoints({
    answer: answerText,
    keyPoints: question.keyPoints,
    keywordAliases: question.keywordAliases,
    keyPointWeights: question.keyPointWeights,
  });
  const input: InterviewCoachInput = {
    question: question.question,
    answer: answerText,
    keyPoints: question.keyPoints,
    missingPoints: match.missingPoints.map(({ index, point }) => ({ index, point })),
    priorFollowUps: priorFollowUps ?? [],
  };

  const personal = personalAiEnv(request, scope.value);
  if (personal.error) return personal.error;
  // Interview coaching degrades to the deterministic follow-up instead of blocking practice.
  if (await serverAiQuotaResponse(scope.value, personal.env)) {
    return Response.json({ followUp: fallbackInterviewFollowUp(input) });
  }
  try {
    const followUp = await generateInterviewFollowUp(
      input,
      createInterviewCoachCompletion("interview_follow_up", personal.env),
    );
    return Response.json({ followUp });
  } catch {
    return Response.json({ followUp: fallbackInterviewFollowUp(input) });
  }
}
