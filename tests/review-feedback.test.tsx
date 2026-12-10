import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ReviewRecallFeedback } from "../components/review/review-recall-feedback";
import { recordKnowledgeLearn, recordKnowledgeRecall } from "../lib/knowledge/attempts";

const { state: previousState } = recordKnowledgeLearn({
  id: "learn",
  userId: "student",
  questionId: "question",
  attemptedAt: "2026-12-05T06:00:00Z",
  selfRating: 2,
});

const input = {
  id: "attempt",
  userId: "student",
  questionId: "question",
  attemptedAt: "2026-12-06T06:00:00Z",
  answerText: "键值条目分配到不同槽位",
  keyPoints: ["桶结构", "扩容阈值"],
  previousState,
};

const resultContext = {
  question: "HashMap 如何定位桶及触发扩容？",
  mastery: 2,
  nextReviewLabel: "12/07 09:00",
  aiNote: null,
  referenceAnswer: "哈希定位桶，超出阈值时扩容。",
};

describe("mobile review scoring feedback", () => {
  it("shows the saved status and suggestion before collapsed scoring details and the reference answer", () => {
    const { attempt } = recordKnowledgeRecall({
      ...input,
      aiAnalysis: {
        semanticScore: 60,
        verdict: "partial",
        summary: "说出了分桶思路",
        coveredPoints: [{ index: 0, evidence: "条目分配到不同槽位" }],
        missingPoints: [{ index: 1, guidance: "说出触发扩容的条件" }],
        misconceptions: [],
        improvedAnswer: "使用桶存储条目，超过阈值触发扩容。",
      },
    });

    const html = renderToStaticMarkup(<ReviewRecallFeedback attempt={attempt} {...resultContext} />);
    const [visible] = html.split("<details");
    expect(visible).toContain("复习已记录");
    expect(visible).toContain("下次复习 · 12/07 09:00");
    expect(visible).toContain("下次优先回忆「扩容阈值」");
    expect(visible).not.toContain(input.answerText);
    expect(html).not.toMatch(/<details[^>]*\sopen(?:\s|=|>)/u);
    expect(html).toMatch(/计分与作答详情.*本次计分覆盖率 60% · 掌握度 2.*采用 AI 语义复核.*桶结构 · 条目分配到不同槽位/u);
    expect(html).toMatch(/参考答案.*哈希定位桶，超出阈值时扩容。/u);
  });

  it("shows rule scoring and a concrete next point when AI is unavailable", () => {
    const { attempt } = recordKnowledgeRecall({ ...input, answerText: "桶结构" });
    const html = renderToStaticMarkup(
      <ReviewRecallFeedback {...resultContext} attempt={attempt} aiNote="AI 暂时不可用。" referenceAnswer={null} />,
    );

    expect(html).toContain("采用关键点规则匹配");
    expect(html).toContain("下次优先回忆「扩容阈值」");
    expect(html).toContain("AI 暂时不可用。");
    expect(html).not.toContain("AI 认可的表达");
    expect(html).not.toContain("参考答案");
  });
});
