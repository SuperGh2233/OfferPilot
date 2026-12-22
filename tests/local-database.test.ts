import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

import { describe, expect, it } from "vitest";

import { algorithmCatalog } from "../lib/algorithm/catalog";
import { createAlgorithmDemoData } from "../lib/algorithm/demo-store";
import { knowledgeQuestions } from "../lib/knowledge/catalog";
import { createKnowledgeDemoData } from "../lib/knowledge/demo-store";
import { LocalTrainingDatabase } from "../lib/local-database";
import { createDemoProfile } from "../lib/profile/demo-store";
import type { AlgorithmCodeAnalysis } from "../lib/ai/code-analysis";

const analysis: AlgorithmCodeAnalysis = {
  solutionType: "other",
  complexity: { time: "O(n)", space: "O(1)" },
  summary: "遍历并处理输入。",
  mistakes: [],
  weaknessTags: ["java_api"],
  goodPoints: ["代码结构清晰。"],
  minimalChanges: [],
};

describe("local SQLite training database", () => {
  it("rejects a malformed browser snapshot import as a client error", async () => {
    const directory = await mkdtemp(join(tmpdir(), "offerpilot-import-"));
    const database = new LocalTrainingDatabase(join(directory, "offerpilot.sqlite"));
    try {
      for (const snapshot of [null, {}, { profile: null, algorithm: {}, knowledge: {} }]) {
        expect(() => database.importSnapshot(snapshot as never)).toThrow(RangeError);
      }
      expect(database.peekSnapshot()).toBeNull();
    } finally {
      database.close();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("persists pause/resume across restarts without scheduling missed days off", async () => {
    const directory = await mkdtemp(join(tmpdir(), "offerpilot-pause-"));
    const path = join(directory, "offerpilot.sqlite");
    let database = new LocalTrainingDatabase(path);
    try {
      const initial = database.loadSnapshot(new Date("2026-09-09T04:00:00Z"));
      expect(initial.algorithm.dailyTasks["2026-09-09"]).toHaveLength(2);
      expect(database.setPlanPaused(true, new Date("2026-09-10T04:00:00Z")).pausePeriods)
        .toEqual([{ start: "2026-09-10", end: null }]);
      database.close();
      database = new LocalTrainingDatabase(path);
      const during = database.loadSnapshot(new Date("2026-09-12T04:00:00Z"));
      expect(during.profile.pausePeriods[0].end).toBeNull();
      expect(during.algorithm.dailyTasks["2026-09-12"]).toBeUndefined();
      expect(during.knowledge.dailyTasks["2026-09-12"]).toBeUndefined();
      database.setPlanPaused(false, new Date("2026-09-13T04:00:00Z"));
      const resumed = database.loadSnapshot(new Date("2026-09-13T04:00:00Z"));
      expect(resumed.profile.pausePeriods).toEqual([{ start: "2026-09-10", end: "2026-09-13" }]);
      expect(Object.keys(resumed.algorithm.dailyTasks).sort()).toEqual(["2026-09-09", "2026-09-13"]);
      expect(Object.keys(resumed.knowledge.dailyTasks).sort()).toEqual(["2026-09-09", "2026-09-13"]);
      expect(database.setPlanPaused(false, new Date("2026-09-13T04:00:00Z")).pausePeriods)
        .toEqual(resumed.profile.pausePeriods);
    } finally {
      database.close();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("imports browser data and keeps idempotent training state across restarts", async () => {
    const directory = await mkdtemp(join(tmpdir(), "offerpilot-sqlite-"));
    const path = join(directory, "offerpilot.sqlite");
    const now = new Date("2026-09-11T08:00:00.000Z");
    const profile = {
      ...createDemoProfile("2026-09-09"),
      displayName: "本地数据库用户",
    };
    let database = new LocalTrainingDatabase(path);

    try {
      expect(database.peekSnapshot(now)).toBeNull();
      const imported = database.importSnapshot({
        profile,
        algorithm: createAlgorithmDemoData(profile.planStartDate, profile.timeZone),
        knowledge: createKnowledgeDemoData(profile.planStartDate, profile.timeZone),
      }, now);
      expect(imported.profile.displayName).toBe("本地数据库用户");
      expect(imported.algorithm.dailyTasks["2026-09-11"]).toHaveLength(2);
      expect(imported.knowledge.dailyTasks["2026-09-11"]).toHaveLength(3);
      expect(imported.algorithm.dailyTasks["2026-09-09"].every((task) => task.backfilled)).toBe(true);
      expect(imported.knowledge.dailyTasks["2026-09-10"].every((task) => task.backfilled)).toBe(true);

      const problem = algorithmCatalog[0];
      const started = database.startAlgorithm(problem.id, now);
      const completion = database.completeAlgorithm({
        attemptId: started.id,
        problemId: problem.id,
        finishedAt: new Date(now.getTime() + 10 * 60 * 1000).toISOString(),
        result: "first_ac",
        independence: "independent",
        waCount: 0,
        mistakeTags: [],
        code: "class Solution {}",
      });
      expect(completion.state.mastery).toBeGreaterThan(0);
      expect(database.completeAlgorithm({
        attemptId: started.id,
        problemId: problem.id,
        finishedAt: completion.attempt.finishedAt!,
        result: "first_ac",
        independence: "independent",
        waCount: 0,
        mistakeTags: [],
      })).toEqual(completion);
      expect(database.saveAlgorithmAnalysis({
        attemptId: started.id,
        problemId: problem.id,
        aiAnalysis: analysis,
      }).aiAnalysis).toEqual(analysis);

      database.close();
      database = new LocalTrainingDatabase(path);
      const reopened = database.peekSnapshot(now)!;
      expect(reopened.algorithm.attempts).toHaveLength(1);
      expect(reopened.algorithm.attempts[0].aiAnalysis).toEqual(analysis);
      expect(reopened.algorithm.states[problem.id].mastery).toBe(completion.state.mastery);
      expect(reopened.algorithm.dailyTasks["2026-09-09"]).toEqual(imported.algorithm.dailyTasks["2026-09-09"].map((task) =>
        task.problemId === problem.id ? { ...task, status: "completed", completedAt: completion.attempt.finishedAt } : task));

      const canceledAttempt = database.startAlgorithm(problem.id, now);
      database.cancelAlgorithm(canceledAttempt.id, problem.id);
      const afterCancel = database.loadSnapshot(now);
      expect(afterCancel.algorithm.activeAttempts[problem.id]).toBeUndefined();
      expect(afterCancel.algorithm.attempts).toHaveLength(1);
      expect(afterCancel.algorithm.states[problem.id].mastery).toBe(completion.state.mastery);

      const question = knowledgeQuestions.find((candidate) =>
        candidate.questionType === "main" && candidate.isCore6Weeks,
      )!;
      const attemptId = crypto.randomUUID();
      const learned = database.recordKnowledge({
        attemptId,
        mode: "learn",
        questionId: question.id,
        attemptedAt: now.toISOString(),
        selfRating: 4,
      });
      expect(learned.state.mastery).toBe(55);
      expect(database.recordKnowledge({
        attemptId,
        mode: "learn",
        questionId: question.id,
        attemptedAt: now.toISOString(),
        selfRating: 4,
      })).toEqual(learned);
      expect(database.loadSnapshot(now).knowledge.attempts).toHaveLength(1);
    } finally {
      database.close();
      await rm(directory, { recursive: true, force: true });
    }
  });
});
