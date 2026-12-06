import { personalAiEnv } from "@/lib/ai/request-settings";
import {
  fallbackInterviewSummary,
  generateInterviewSummary,
  validateSummaryInput,
  type InterviewSummaryInput,
} from "@/lib/interview/ai-coach";
import { createInterviewCoachCompletion } from "@/lib/interview/ai-coach-server";
import { jsonError } from "@/lib/validation";

import { resolveAiScope, serverAiQuotaResponse } from "../_shared";

export async function POST(request: Request) {
  const scope = await resolveAiScope("请先登录后使用面试总结。");
  if (!scope.ok) return scope.response;

  let input: InterviewSummaryInput;
  try {
    const raw = await request.text();
    if (raw.length > 12_000) return jsonError("请求内容太长。", 413);
    input = JSON.parse(raw) as InterviewSummaryInput;
    validateSummaryInput(input);
  } catch {
    return jsonError("面试报告参数无效。", 400);
  }

  const personal = personalAiEnv(request, scope.value);
  if (personal.error) return personal.error;
  if (await serverAiQuotaResponse(scope.value, personal.env)) {
    return Response.json({ summary: fallbackInterviewSummary(input) });
  }
  try {
    const summary = await generateInterviewSummary(
      input,
      createInterviewCoachCompletion("interview_summary", personal.env),
    );
    return Response.json({ summary });
  } catch {
    return Response.json({ summary: fallbackInterviewSummary(input) });
  }
}
