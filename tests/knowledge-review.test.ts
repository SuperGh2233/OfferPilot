import { describe, expect, it } from "vitest";

import { GET as getCards } from "../app/api/knowledge/cards/route";
import { knowledgeQuestions } from "../lib/knowledge/catalog";
import type { KnowledgeDemoData, LocalKnowledgeTask } from "../lib/knowledge/demo-store";
import { buildKnowledgeReviewQueue, nextKnowledgeReviewAt } from "../lib/knowledge/review-queue";
import type { KnowledgeStatePayload } from "../lib/knowledge/attempts";

const task = (questionId: string, date: string, overrides: Partial<LocalKnowledgeTask> = {}): LocalKnowledgeTask => ({
  questionId,
  taskType: "new",
  reason: "week_1_new",
  sortOrder: 0,
  date,
  status: "pending",
  completedAt: null,
  ...overrides,
} as LocalKnowledgeTask);

const state = (questionId: string, nextReviewAt: string): KnowledgeStatePayload => ({
  userId: "u",
  questionId,
  mastery: 40,
  attemptCount: 1,
  lastAttemptAt: "2026-12-01T00:00:00.000Z",
  nextReviewAt,
  status: "learning",
  learnCount: 1,
  recallCount: 0,
  lastRecallAt: null,
  lastRecallCoverageScore: null,
});

function data(overrides: Partial<KnowledgeDemoData>): KnowledgeDemoData {
  return { version: 1, planStartDate: "2026-12-01", states: {}, attempts: [], dailyTasks: {}, ...overrides };
}

const now = Date.parse("2026-12-06T04:00:00.000Z");

describe("buildKnowledgeReviewQueue", () => {
  it("orders today, then oldest backlog, then untasked due reviews, without duplicates", () => {
    const queue = buildKnowledgeReviewQueue({
      todayKey: "2026-12-06",
      now,
      data: data({
        states: {
          b: state("b", "2026-12-05T00:00:00.000Z"),
          due: state("due", "2026-12-04T00:00:00.000Z"),
          later: state("later", "2026-12-09T00:00:00.000Z"),
        },
        dailyTasks: {
          "2026-12-06": [task("t2", "2026-12-06", { sortOrder: 2 }), task("t1", "2026-12-06", { sortOrder: 1 }), task("done", "2026-12-06", { status: "completed" })],
          "2026-12-04": [task("b", "2026-12-04", { taskType: "review", reason: "review_due" })],
          "2026-12-03": [task("old", "2026-12-03")],
          "2026-12-07": [task("future", "2026-12-07")],
          "2026-11-30": [task("before-plan", "2026-11-30")],
        },
      }),
    });
    expect(queue).toEqual([
      { questionId: "t1", mode: "learn", source: "today" },
      { questionId: "t2", mode: "learn", source: "today" },
      { questionId: "old", mode: "learn", source: "backlog" },
      { questionId: "b", mode: "recall", source: "backlog" },
      { questionId: "due", mode: "recall", source: "due" },
    ]);
  });

  it("offers only reviews due before the pause while paused", () => {
    const queue = buildKnowledgeReviewQueue({
      todayKey: "2026-12-06",
      now,
      pauseStartedAt: Date.parse("2026-12-03T19:00:00.000Z"),
      data: data({ states: { early: state("early", "2026-12-02T00:00:00.000Z"), during: state("during", "2026-12-05T00:00:00.000Z") } }),
    });
    expect(queue.map((item) => item.questionId)).toEqual(["early"]);
  });

  it("reports the next future review for the finished screen", () => {
    const value = data({ states: { a: state("a", "2026-12-09T00:00:00.000Z"), b: state("b", "2026-12-07T00:00:00.000Z"), c: state("c", "2026-12-01T00:00:00.000Z") } });
    expect(nextKnowledgeReviewAt(value, now)).toBe("2026-12-07T00:00:00.000Z");
    expect(nextKnowledgeReviewAt(data({}), now)).toBeNull();
  });
});

describe("GET /api/knowledge/cards", () => {
  const request = (ids: string) => new Request(`http://localhost/api/knowledge/cards?ids=${ids}`);

  it("returns card-sized content for known IDs and skips unknown ones", async () => {
    const [first, second] = knowledgeQuestions;
    const unknown = "00000000-0000-4000-8000-000000000000";
    const response = getCards(request([first.id, second.id, first.id, unknown].join(",")));
    expect(response.status).toBe(200);
    const { cards } = await response.json();
    expect(cards.map((card: { id: string }) => card.id)).toEqual([first.id, second.id]);
    expect(Object.keys(cards[0]).sort()).toEqual(
      ["category", "id", "keyPointWeights", "keyPoints", "keywordAliases", "question", "shortAnswer", "topic"],
    );
  });

  it("rejects empty, malformed and oversized requests", () => {
    expect(getCards(request("")).status).toBe(400);
    expect(getCards(request("not-a-uuid")).status).toBe(400);
    const many = knowledgeQuestions.slice(0, 51).map((question) => question.id).join(",");
    expect(getCards(request(many)).status).toBe(400);
  });
});
