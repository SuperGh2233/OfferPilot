import { getKnowledgeQuestion } from "@/lib/knowledge/catalog";
import type { KnowledgeReviewCard } from "@/lib/knowledge/review-card";
import { jsonError } from "@/lib/validation";

const MAX_CARDS = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Card-sized Knowledge content for the mobile review deck. The catalog is the
 * same public content already prerendered on question pages, so no session is
 * needed; responses are cacheable because the catalog only changes on deploy.
 */
export function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("ids") ?? "";
  const ids = [...new Set(raw.split(",").map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0 || ids.length > MAX_CARDS || ids.some((id) => !UUID.test(id))) {
    return jsonError(`ids 必须是 1–${MAX_CARDS} 个有效题目 ID。`, 400);
  }

  const cards: KnowledgeReviewCard[] = [];
  for (const id of ids) {
    const question = getKnowledgeQuestion(id);
    if (!question) continue;
    cards.push({
      id: question.id,
      category: question.category,
      topic: question.topic,
      question: question.question,
      shortAnswer: question.shortAnswer,
      keyPoints: question.keyPoints,
      keywordAliases: question.keywordAliases,
      keyPointWeights: question.keyPointWeights,
    });
  }
  return Response.json({ cards }, { headers: { "Cache-Control": "public, max-age=3600" } });
}
