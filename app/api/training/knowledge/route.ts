import { NextResponse } from "next/server";

import { parseKnowledgeRecallAnalysis, type KnowledgeRecallAnalysis } from "@/lib/ai/knowledge-recall-analysis";
import type { KnowledgeSelfRating } from "@/lib/mastery/knowledge";
import type { RecordCloudKnowledgeInput } from "@/lib/supabase/training";

import { trainingBackend } from "../_backend";
import { requestObject, requestUuid, trainingError, unauthorized } from "../_shared";

/**
 * AI recall analysis is client-submitted, so it is structurally validated before scoring.
 * The check is question-agnostic: out-of-range point indexes only affect display, never the score.
 */
function optionalRecallAnalysis(value: unknown): KnowledgeRecallAnalysis | null {
  if (value === undefined || value === null) return null;
  try {
    return parseKnowledgeRecallAnalysis(value, Number.MAX_SAFE_INTEGER);
  } catch {
    throw new RangeError("aiAnalysis 结构无效。");
  }
}

function attemptInput(body: Record<string, unknown>): RecordCloudKnowledgeInput {
  const attemptId = requestUuid(body.attemptId, "attemptId");
  const questionId = requestUuid(body.questionId, "questionId");
  const attemptedAt = new Date().toISOString();

  if (body.mode === "learn") {
    if (typeof body.selfRating !== "number" || ![1, 2, 3, 4].includes(body.selfRating)) {
      throw new RangeError("selfRating 必须是 1 到 4。");
    }
    return { attemptId, mode: "learn", questionId, attemptedAt, selfRating: body.selfRating as KnowledgeSelfRating };
  }
  if (body.mode === "recall") {
    if (typeof body.answerText !== "string" || body.answerText.length > 20_000) {
      throw new RangeError("answerText 必须是长度不超过 20000 的字符串。");
    }
    return {
      attemptId,
      mode: "recall",
      questionId,
      attemptedAt,
      answerText: body.answerText,
      aiAnalysis: optionalRecallAnalysis(body.aiAnalysis),
    };
  }
  throw new RangeError("mode 必须是 learn 或 recall。");
}

export async function POST(request: Request) {
  try {
    const backend = await trainingBackend();
    if (!backend) return unauthorized();
    const result = await backend.recordKnowledge(attemptInput(await requestObject(request)));
    return NextResponse.json({ mutation: { kind: "knowledge_record", result } });
  } catch (error) {
    return trainingError(error);
  }
}
