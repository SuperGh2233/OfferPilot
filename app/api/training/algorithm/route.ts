import { NextResponse } from "next/server";

import { isAlgorithmCodeAnalysis, type AlgorithmCodeAnalysis } from "@/lib/ai/code-analysis";
import type { AlgorithmIndependence, AlgorithmMistakeTag, AlgorithmResult } from "@/lib/mastery/algorithm";

import { trainingBackend } from "../_backend";
import { requestNonEmpty, requestObject, requestUuid, trainingError, unauthorized } from "../_shared";

const RESULTS: readonly AlgorithmResult[] = ["first_ac", "wa_then_ac", "failed"];
const INDEPENDENCE: readonly AlgorithmIndependence[] = ["independent", "small_hint", "solution_hint", "full_solution"];
const MISTAKE_TAGS: readonly AlgorithmMistakeTag[] = [
  "no_idea", "wrong_idea", "boundary", "pointer", "state",
  "java_syntax", "java_api", "data_structure", "complexity", "careless",
];

function oneOf<T extends string>(allowed: readonly T[], value: unknown, label: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T)) throw new RangeError(`${label} 无效。`);
  return value as T;
}

function optionalAnalysis(value: unknown): AlgorithmCodeAnalysis | null {
  if (value === null || value === undefined) return null;
  if (!isAlgorithmCodeAnalysis(value)) throw new RangeError("aiAnalysis 无效。");
  return value;
}

function completionInput(body: Record<string, unknown>, problemId: string) {
  const attemptId = requestUuid(body.attemptId, "attemptId");
  const finishedAt = requestNonEmpty(body.finishedAt, "finishedAt");
  const finishedTime = new Date(finishedAt).getTime();
  if (!Number.isFinite(finishedTime) || finishedTime > Date.now() + 60_000) {
    throw new RangeError("finishedAt 必须是有效且不晚于当前时间的日期。");
  }
  const result = oneOf(RESULTS, body.result, "result");
  const independence = oneOf(INDEPENDENCE, body.independence, "independence");
  if (!Number.isSafeInteger(body.waCount) || Number(body.waCount) < 0 || Number(body.waCount) > 3) {
    throw new RangeError("waCount 必须是 0、1、2 或 3。");
  }
  if (!Array.isArray(body.mistakeTags)) throw new RangeError("mistakeTags 无效。");
  const mistakeTags = body.mistakeTags.map((tag) => {
    if (typeof tag !== "string" || !MISTAKE_TAGS.includes(tag as AlgorithmMistakeTag)) {
      throw new RangeError("mistakeTags 无效。");
    }
    return tag as AlgorithmMistakeTag;
  });
  const code = body.code === null || body.code === undefined ? null : requestNonEmpty(body.code, "code");
  if (code && code.length > 20_000) throw new RangeError("code 不能超过 20000 个字符。");
  return {
    attemptId,
    problemId,
    finishedAt,
    result,
    independence,
    waCount: Number(body.waCount),
    mistakeTags,
    code,
    aiAnalysis: optionalAnalysis(body.aiAnalysis),
  };
}

export async function POST(request: Request) {
  try {
    const backend = await trainingBackend();
    if (!backend) return unauthorized();
    const body = await requestObject(request);
    const action = body.action;

    if (action === "import_completed") {
      const ids = body.problemIds;
      if (
        !Array.isArray(ids)
        || ids.length === 0
        || ids.length > 100
        || ids.some((id) => typeof id !== "string" || id.trim().length === 0)
      ) {
        throw new RangeError("problemIds 必须包含 1–100 个有效题目。");
      }
      const result = await backend.importAlgorithms([...new Set(ids as string[])]);
      return NextResponse.json({ ...result, snapshot: await backend.loadSnapshot() });
    }

    const problemId = requestNonEmpty(body.problemId, "problemId");

    switch (action) {
      case "cancel": {
        const attemptId = requestUuid(body.attemptId, "attemptId");
        await backend.cancelAlgorithm(attemptId, problemId);
        return NextResponse.json({ mutation: { kind: "algorithm_cancel", attemptId, problemId } });
      }
      case "save_ai_analysis": {
        const attemptId = requestUuid(body.attemptId, "attemptId");
        const aiAnalysis = optionalAnalysis(body.aiAnalysis);
        if (!aiAnalysis) throw new RangeError("aiAnalysis 无效。");
        const attempt = await backend.saveAlgorithmAnalysis({ attemptId, problemId, aiAnalysis });
        return NextResponse.json({ mutation: { kind: "algorithm_analysis", attempt } });
      }
      case "start": {
        const startedAt = new Date();
        const attempt = await backend.startAlgorithm(problemId, startedAt);
        return NextResponse.json({ mutation: { kind: "algorithm_start", attempt, taskTime: startedAt.toISOString() } });
      }
      case "complete": {
        const completion = await backend.completeAlgorithm(completionInput(body, problemId));
        return NextResponse.json({ mutation: { kind: "algorithm_complete", completion } });
      }
      default:
        throw new RangeError("action 必须是 start、cancel、complete、save_ai_analysis 或 import_completed。");
    }
  } catch (error) {
    return trainingError(error);
  }
}
