import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  algorithmAttemptFromRow,
  algorithmStateFromRow,
  cancelCloudAlgorithmAttempt,
  CloudTrainingConflictError,
  knowledgeAttemptFromRow,
  knowledgeStateFromRow,
  importCloudAlgorithms,
  loadCloudTrainingSnapshot,
  profileFromRow,
  recordCloudKnowledgeAttempt,
  saveCloudAlgorithmAnalysis,
  updateCloudProfile,
} from "../lib/supabase/training";
import { algorithmCatalog } from "../lib/algorithm/catalog";
import {
  knowledgeQuestions,
  knowledgeTopicDependencyGraph,
} from "../lib/knowledge/catalog";
import { getKnowledgeRecallHistory } from "../lib/knowledge/recall-history";
import type { DemoProfile } from "../lib/profile/demo-store";
import type {
  AlgorithmAttempt,
  KnowledgeAttempt,
  Profile,
  UserAlgorithmState,
  UserKnowledgeState,
} from "../types/database";

const profile: Profile = {
  id: "user-1",
  display_name: "秋招选手",
  timezone: "Asia/Shanghai",
  plan_start_date: "2026-09-09",
  pause_periods: [],
  daily_new_algorithm_count: 2,
  daily_review_algorithm_count: 1,
  daily_new_knowledge_count: 3,
  daily_review_knowledge_count: 3,
  created_at: "2026-09-09T00:00:00.000Z",
  updated_at: "2026-09-09T00:00:00.000Z",
};

type FakeResult = { data: unknown; error: null };

class FakeSupabase {
  readonly insertedTasks: unknown[] = [];
  readonly ranges: Record<string, [number, number][]> = {};
  competingTask: Record<string, unknown> | null = null;
  rpcError: { code: string; message: string } | null = null;

  constructor(private readonly rows: Record<string, unknown[]>) {}

  async rpc(name: string, args: { p_tasks: unknown }) {
    if (name !== "ensure_daily_training_tasks" && name !== "append_knowledge_training_tasks") {
      throw new Error(`Unexpected RPC: ${name}`);
    }
    if (this.rpcError) return { data: null, error: this.rpcError };
    const tasks = args.p_tasks as Record<string, unknown>[];
    const stored = (this.rows.daily_tasks ??= []);

    if (name === "append_knowledge_training_tasks") {
      const dates = new Set(tasks.map((task) => task.task_date));
      for (const task of tasks) {
        const alreadyStored = stored.some((row) => {
          const existing = row as Record<string, unknown>;
          return existing.task_date === task.task_date
            && existing.knowledge_question_id === task.knowledge_question_id;
        });
        if (alreadyStored) continue;
        const maxSort = stored
          .filter((row) => (row as Record<string, unknown>).task_date === task.task_date
            && Boolean((row as Record<string, unknown>).knowledge_question_id))
          .reduce<number>(
            (max, row) => Math.max(max, Number((row as Record<string, unknown>).sort_order ?? -1)),
            -1,
          );
        const persisted = {
          id: `task-${stored.length + 1}`,
          algorithm_problem_id: null,
          knowledge_question_id: null,
          completed_at: null,
          metadata: {},
          created_at: "2026-09-11T08:00:00.000Z",
          updated_at: "2026-09-11T08:00:00.000Z",
          ...task,
          sort_order: maxSort + 1,
        };
        this.insertedTasks.push(task);
        stored.push(persisted);
      }
      return {
        data: stored.filter((row) => dates.has((row as Record<string, unknown>).task_date)),
        error: null,
      };
    }
    // Simulate a concurrent tab committing a different day's assignment
    // between the snapshot SELECT and its atomic ensure RPC.
    if (this.competingTask) {
      stored.push(this.competingTask);
      this.competingTask = null;
    }
    const groups = new Set(tasks.map((task) =>
      `${task.task_date}:${task.algorithm_problem_id ? "algorithm" : "knowledge"}`,
    ));
    for (const group of groups) {
      const selected = tasks.filter((task) =>
        `${task.task_date}:${task.algorithm_problem_id ? "algorithm" : "knowledge"}` === group,
      );
      const exemplar = selected[0];
      const isAlgorithm = Boolean(exemplar.algorithm_problem_id);
      const alreadyAssigned = stored.some((row) => {
        const task = row as Record<string, unknown>;
        return task.task_date === exemplar.task_date
          && Boolean(task.algorithm_problem_id) === isAlgorithm;
      });
      if (alreadyAssigned) continue;
      for (const task of selected) {
        this.insertedTasks.push(task);
        stored.push({
          id: `task-${stored.length + 1}`,
          algorithm_problem_id: null,
          knowledge_question_id: null,
          completed_at: null,
          metadata: {},
          created_at: "2026-09-11T08:00:00.000Z",
          updated_at: "2026-09-11T08:00:00.000Z",
          ...task,
        });
      }
    }
    const dates = new Set(tasks.map((task) => task.task_date));
    return { data: stored.filter((row) => dates.has((row as Record<string, unknown>).task_date)), error: null };
  }

  from(table: string) {
    const filters: [string, unknown][] = [];
    let bounds: [number, number] | null = null;
    const result = (): FakeResult => {
      let data = [...(this.rows[table] ?? [])];
      for (const [column, value] of filters) {
        data = data.filter((row) => (row as Record<string, unknown>)[column] === value);
      }
      if (bounds) data = data.slice(bounds[0], bounds[1] + 1);
      return { data, error: null };
    };
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => {
        filters.push([column, value]);
        return query;
      },
      order: () => query,
      range: (from: number, to: number) => {
        bounds = [from, to];
        (this.ranges[table] ??= []).push([from, to]);
        return query;
      },
      maybeSingle: async () => {
        const rows = result().data as unknown[];
        return { data: rows[0] ?? null, error: null };
      },
      single: async () => {
        const rows = result().data as unknown[];
        return { data: rows[0] ?? null, error: null };
      },
      insert: async (rows: unknown | unknown[]) => {
        const values = Array.isArray(rows) ? rows : [rows];
        if (table === "daily_tasks") {
          this.insertedTasks.push(...values);
          const storedTasks = (this.rows.daily_tasks ??= []);
          for (const value of values) {
            storedTasks.push({
              id: `task-${storedTasks.length + 1}`,
              algorithm_problem_id: null,
              knowledge_question_id: null,
              completed_at: null,
              metadata: {},
              created_at: "2026-09-11T08:00:00.000Z",
              updated_at: "2026-09-11T08:00:00.000Z",
              ...(value as Record<string, unknown>),
            });
          }
        }
        return { data: null, error: null };
      },
      then: (
        resolve: (value: FakeResult) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => Promise.resolve(result()).then(resolve, reject),
    };
    return query;
  }
}

function cloudRows(algorithmAttempts: AlgorithmAttempt[] = []) {
  return {
    profiles: [profile],
    algorithm_problems: algorithmCatalog.map((problem) => ({
      id: `db-${problem.id}`,
      leetcode_id: problem.leetcodeId,
    })),
    algorithm_attempts: algorithmAttempts,
    user_algorithm_state: [],
    knowledge_attempts: [],
    user_knowledge_state: [],
    daily_tasks: [],
  };
}

describe("Supabase training adapter", () => {
  it("maps profile rows to the shared UI profile and rejects unsupported timezones", () => {
    expect(profileFromRow(profile)).toMatchObject({
      displayName: "秋招选手",
      timeZone: "Asia/Shanghai",
      planStartDate: "2026-09-09",
      pausePeriods: [],
      dailyNewAlgorithmCount: 2,
      dailyReviewKnowledgeCount: 3,
    });
    expect(() => profileFromRow({ ...profile, timezone: "Mars/Olympus" }))
      .toThrow(/Unsupported profile timezone/);
  });

  it("rejects malformed profile request shapes before touching Supabase", async () => {
    await expect(
      updateCloudProfile(
        {} as never,
        "user-1",
        { version: 1 } as DemoProfile,
      ),
    ).rejects.toThrow(/Profile fields are invalid/);
  });

  it("rejects a recall before the question was learned as a client error", async () => {
    const empty = { eq: () => empty, maybeSingle: async () => ({ data: null, error: null }) };
    const client = { from: () => ({ select: () => empty }), rpc: async () => ({ data: null, error: null }) };
    await expect(recordCloudKnowledgeAttempt(client as never, "user-1", {
      attemptId: "00000000-0000-4000-8000-000000000001",
      mode: "recall",
      questionId: knowledgeQuestions[0].id,
      attemptedAt: "2026-09-09T08:00:00.000Z",
      answerText: "answer",
    })).rejects.toBeInstanceOf(RangeError);
  });

  it("maps a Supabase P0002 mutation error to a retryable conflict", async () => {
    const client = {
      from: () => ({
        select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: profile, error: null }) }) }),
        update: () => ({
          eq: () => ({
            select: () => ({
              single: async () => ({
                data: null,
                error: { code: "P0002", message: "Open attempt not found" },
              }),
            }),
          }),
        }),
      }),
    };
    await expect(
      updateCloudProfile(client as never, "user-1", profileFromRow(profile)),
    ).rejects.toBeInstanceOf(CloudTrainingConflictError);
  });

  it("imports only missing algorithm states and schedules a conservative review", async () => {
    let importedRows: Record<string, unknown>[] = [];
    const completedTaskProblemIds: unknown[][] = [];
    const client = {
      from: (table: string) => {
        if (table === "algorithm_problems") {
          return {
            select: () => ({
              in: async () => ({
                data: [
                  { id: "db-1", leetcode_id: 1 },
                  { id: "db-49", leetcode_id: 49 },
                ],
                error: null,
              }),
            }),
          };
        }
        if (table === "user_algorithm_state") {
          return {
            select: () => ({
              eq: () => ({
                in: async () => ({
                  data: [{ problem_id: "db-1" }],
                  error: null,
                }),
              }),
            }),
            upsert: async (rows: Record<string, unknown>[]) => {
              importedRows = rows;
              return { data: null, error: null };
            },
          };
        }
        const query = {
          eq: () => query,
          in: (_column: string, values: unknown[]) => {
            completedTaskProblemIds.push(values);
            return query;
          },
          then: (
            resolve: (value: FakeResult) => unknown,
            reject?: (reason: unknown) => unknown,
          ) => Promise.resolve({ data: null, error: null }).then(resolve, reject),
        };
        return { update: () => query };
      },
    };

    await expect(importCloudAlgorithms(
      client as never,
      "user-1",
      ["1", "49"],
      new Date("2026-09-13T04:00:00.000Z"),
    )).resolves.toEqual({ importedCount: 1, skippedCount: 1 });
    expect(importedRows).toEqual([expect.objectContaining({
      user_id: "user-1",
      problem_id: "db-49",
      mastery: 60,
      attempt_count: 1,
      next_review_at: "2026-09-16T04:00:00.000Z",
      status: "learning",
    })]);
    expect(completedTaskProblemIds).toContainEqual(["db-49"]);
  });

  it("paginates long histories and persists missed-day assignments once", async () => {
    const attempts: AlgorithmAttempt[] = Array.from({ length: 1_001 }, (_, index) => ({
      id: `attempt-${index}`,
      user_id: "user-1",
      problem_id: `db-${algorithmCatalog[0].id}`,
      started_at: `2026-09-09T01:00:00.${String(index).padStart(3, "0")}Z`,
      finished_at: "2026-09-09T01:20:00.000Z",
      duration_seconds: 1_200,
      result: "first_ac",
      independence: "independent",
      wa_count: 0,
      mistake_tags: [],
      code: null,
      ai_analysis: null,
      attempt_score: 88,
      mastery_before: null,
      mastery_after: 88,
      created_at: "2026-09-09T01:00:00.000Z",
      updated_at: "2026-09-09T01:20:00.000Z",
    }));
    const fake = new FakeSupabase(cloudRows(attempts));

    const snapshot = await loadCloudTrainingSnapshot(
      fake as never,
      "user-1",
      new Date("2026-09-11T08:00:00.000Z"),
    );

    expect(snapshot.algorithm.attempts).toHaveLength(1_001);
    expect(fake.ranges.algorithm_attempts).toEqual([[0, 999], [1_000, 1_999]]);
    const algorithmInserted = fake.insertedTasks.filter((row) =>
      (row as Record<string, unknown>).algorithm_problem_id,
    );
    const knowledgeInserted = fake.insertedTasks.filter((row) =>
      (row as Record<string, unknown>).knowledge_question_id,
    );
    expect(algorithmInserted).toHaveLength(6);
    expect(knowledgeInserted.length).toBeGreaterThan(0);
    expect(fake.insertedTasks).toHaveLength(algorithmInserted.length + knowledgeInserted.length);
    expect(fake.insertedTasks).toContainEqual(expect.objectContaining({
      user_id: "user-1",
      task_date: "2026-09-09",
      status: "pending",
      metadata: { source: "backfill" },
    }));

    const firstInsertCount = fake.insertedTasks.length;
    const repeated = await loadCloudTrainingSnapshot(
      fake as never,
      "user-1",
      new Date("2026-09-11T08:00:00.000Z"),
    );
    expect(fake.insertedTasks).toHaveLength(firstInsertCount);
    expect(repeated.algorithm.dailyTasks["2026-09-09"][0].backfilled).toBe(true);
    expect(repeated.algorithm.dailyTasks["2026-09-11"]).toHaveLength(2);
    expect(Object.values(repeated.knowledge.dailyTasks).flat().length).toBeGreaterThan(0);
  });

  it("atomically appends same-day Knowledge tasks when prerequisite gating left quota unused", async () => {
    const dependencyByTopic = new Map(
      knowledgeTopicDependencyGraph.nodes.map((node) => [node.topicId, node]),
    );
    const rootQuestion = knowledgeQuestions.find((question) =>
      question.isCore6Weeks
      && question.questionType === "main"
      && (question.category === "Java基础" || question.category === "Java集合")
      && (dependencyByTopic.get(question.topicId)?.prerequisiteTopicIds.length ?? 0) === 0,
    );
    expect(rootQuestion).toBeDefined();

    const rows: Record<string, unknown[]> = cloudRows();
    rows.daily_tasks = [{
      id: "existing-knowledge-task",
      user_id: "user-1",
      task_date: "2026-09-09",
      task_type: "new",
      reason: "week_1_new",
      status: "pending",
      algorithm_problem_id: null,
      knowledge_question_id: rootQuestion!.id,
      sort_order: 0,
      completed_at: null,
      metadata: { source: "deterministic_planner" },
      created_at: "2026-09-09T08:00:00.000Z",
      updated_at: "2026-09-09T08:00:00.000Z",
    }];
    const fake = new FakeSupabase(rows);

    const snapshot = await loadCloudTrainingSnapshot(
      fake as never,
      "user-1",
      new Date("2026-09-09T08:00:00.000Z"),
    );

    const appended = fake.insertedTasks.filter((row) =>
      (row as Record<string, unknown>).metadata
      && ((row as Record<string, unknown>).metadata as Record<string, unknown>).source
        === "knowledge_dag_replenishment",
    );
    expect(appended.length).toBeGreaterThan(0);
    expect(snapshot.knowledge.dailyTasks["2026-09-09"].length).toBeGreaterThan(1);
    expect(new Set(snapshot.knowledge.dailyTasks["2026-09-09"].map((task) => task.questionId)).size)
      .toBe(snapshot.knowledge.dailyTasks["2026-09-09"].length);
  });

  it("returns the winning tab's persisted tasks instead of an uncommitted plan", async () => {
    const fake = new FakeSupabase(cloudRows());
    fake.competingTask = {
      id: "competing-task",
      user_id: "user-1",
      task_date: "2026-09-11",
      task_type: "new",
      reason: "week_1_new",
      status: "pending",
      algorithm_problem_id: "db-1",
      knowledge_question_id: null,
      sort_order: 0,
      completed_at: null,
      metadata: { source: "deterministic_planner" },
      created_at: "2026-09-11T08:00:00.000Z",
      updated_at: "2026-09-11T08:00:00.000Z",
    };
    const snapshot = await loadCloudTrainingSnapshot(
      fake as never, "user-1", new Date("2026-09-11T08:00:00.000Z"),
    );
    expect(snapshot.algorithm.dailyTasks["2026-09-11"]).toHaveLength(1);
    expect(snapshot.algorithm.dailyTasks["2026-09-11"][0].problemId).toBe("1");
    expect(fake.insertedTasks.filter((row) => {
      const task = row as Record<string, unknown>;
      return task.task_date === "2026-09-11" && task.algorithm_problem_id;
    })).toHaveLength(0);
  });

  it("fails closed when the atomic task RPC is missing or unavailable", async () => {
    const fake = new FakeSupabase(cloudRows());
    fake.rpcError = { code: "PGRST202", message: "ensure_daily_training_tasks not found" };
    await expect(loadCloudTrainingSnapshot(
      fake as never, "user-1", new Date("2026-09-11T08:00:00.000Z"),
    )).rejects.toThrow(/Ensure daily tasks failed/);
    expect(fake.insertedTasks).toHaveLength(0);
  });

  it("rejects a 100-row cloud catalog when an expected LeetCode id is missing", async () => {
    const rows = cloudRows();
    rows.algorithm_problems = rows.algorithm_problems.map((row, index) =>
      index === 0 ? { ...row, leetcode_id: 999_999 } : row,
    );
    const fake = new FakeSupabase(rows);

    await expect(loadCloudTrainingSnapshot(
      fake as never,
      "user-1",
      new Date("2026-09-11T08:00:00.000Z"),
    )).rejects.toThrow(/catalog is incomplete/);
    expect(fake.insertedTasks).toEqual([]);
  });

  it("maps algorithm UUID rows back to the LeetCode route id", () => {
    const attempt: AlgorithmAttempt = {
      id: "attempt-1",
      user_id: "user-1",
      problem_id: "database-problem-uuid",
      started_at: "2026-09-09T01:00:00.000Z",
      finished_at: "2026-09-09T01:20:00.000Z",
      duration_seconds: 1200,
      result: "first_ac",
      independence: "independent",
      wa_count: 0,
      mistake_tags: ["boundary"],
      code: null,
      ai_analysis: null,
      attempt_score: 88,
      mastery_before: null,
      mastery_after: 88,
      created_at: "2026-09-09T01:00:00.000Z",
      updated_at: "2026-09-09T01:20:00.000Z",
    };
    expect(algorithmAttemptFromRow(attempt, "1")).toMatchObject({
      problemId: "1",
      result: "first_ac",
      mistakeTags: ["boundary"],
      masteryAfter: 88,
    });

    const state: UserAlgorithmState = {
      user_id: "user-1",
      problem_id: "database-problem-uuid",
      mastery: 88,
      attempt_count: 1,
      last_attempt_at: "2026-09-09T01:20:00.000Z",
      next_review_at: "2026-09-16T01:20:00.000Z",
      status: "learning",
      last_result: "first_ac",
      independent_ac_count: 1,
      last_independent_ac_at: "2026-09-09T01:20:00.000Z",
      spaced_independent_ac_at: null,
      created_at: "2026-09-09T01:20:00.000Z",
      updated_at: "2026-09-09T01:20:00.000Z",
    };
    expect(algorithmStateFromRow(state, "1")).toMatchObject({
      problemId: "1",
      mastery: 88,
      lastResult: "first_ac",
    });
    expect(() => algorithmStateFromRow({ ...state, next_review_at: null }, "1"))
      .toThrow(/next_review_at/);
  });

  it("persists post-completion AI analysis on the matching attempt", async () => {
    const aiAnalysis = {
      solutionType: "other" as const,
      complexity: { time: "O(n)", space: "O(1)" },
      summary: "遍历并处理输入。",
      mistakes: [],
      weaknessTags: ["java_api" as const],
      goodPoints: ["代码结构清晰。"],
      minimalChanges: [],
    };
    const attempt: AlgorithmAttempt = {
      id: "attempt-1",
      user_id: "user-1",
      problem_id: "db-1",
      started_at: "2026-09-09T01:00:00.000Z",
      finished_at: "2026-09-09T01:20:00.000Z",
      duration_seconds: 1200,
      result: "first_ac",
      independence: "independent",
      wa_count: 0,
      mistake_tags: [],
      code: "class Solution {}",
      ai_analysis: null,
      attempt_score: 88,
      mastery_before: null,
      mastery_after: 88,
      created_at: "2026-09-09T01:00:00.000Z",
      updated_at: "2026-09-09T01:20:00.000Z",
    };
    let updatePayload: unknown;
    const mutation = {
      eq: () => mutation,
      not: () => mutation,
      select: () => mutation,
      single: async () => ({
        data: { ...attempt, ai_analysis: updatePayload },
        error: null,
      }),
    };
    const client = {
      from: (table: string) => table === "algorithm_problems"
        ? {
            select: () => ({
              eq: () => ({
                single: async () => ({
                  data: { id: "db-1", leetcode_id: 1 },
                  error: null,
                }),
              }),
            }),
          }
        : {
            update: (value: unknown) => {
              updatePayload = (value as { ai_analysis: unknown }).ai_analysis;
              return mutation;
            },
          },
    };

    const saved = await saveCloudAlgorithmAnalysis(client as never, "user-1", {
      attemptId: attempt.id,
      problemId: "1",
      aiAnalysis,
    });

    expect(updatePayload).toEqual(aiAnalysis);
    expect(saved.aiAnalysis).toEqual(aiAnalysis);
    expect(saved.attemptScore).toBe(88);
  });

  it("deletes only the matching open attempt and restores in-progress tasks", async () => {
    const filters: Array<[string, unknown]> = [];
    let restoredTasks: unknown;
    const deletion = {
      eq: (column: string, value: unknown) => {
        filters.push([column, value]);
        return deletion;
      },
      is: (column: string, value: unknown) => {
        filters.push([column, value]);
        return deletion;
      },
      select: () => deletion,
      maybeSingle: async () => ({ data: { id: "attempt-1" }, error: null }),
    };
    const taskUpdate = {
      eq: () => taskUpdate,
      then: (
        resolve: (value: { data: null; error: null }) => unknown,
        reject?: (reason: unknown) => unknown,
      ) => Promise.resolve({ data: null, error: null }).then(resolve, reject),
    };
    const client = {
      from: (table: string) => {
        if (table === "algorithm_problems") {
          return {
            select: () => ({
              eq: () => ({
                single: async () => ({
                  data: { id: "db-1", leetcode_id: 1 },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "algorithm_attempts") {
          return { delete: () => deletion };
        }
        return {
          update: (value: unknown) => {
            restoredTasks = value;
            return taskUpdate;
          },
        };
      },
    };

    await expect(cancelCloudAlgorithmAttempt(client as never, "user-1", {
      attemptId: "attempt-1",
      problemId: "1",
    })).resolves.toBeUndefined();
    expect(filters).toEqual([
      ["id", "attempt-1"],
      ["user_id", "user-1"],
      ["problem_id", "db-1"],
      ["finished_at", null],
    ]);
    expect(restoredTasks).toEqual({ status: "pending", completed_at: null });
  });

  it("restores the saved AI Recall history after repeated cloud snapshot loads", async () => {
    const row: KnowledgeAttempt = {
      id: "saved-recall", user_id: "user-1", question_id: "question-1", mode: "recall",
      self_rating: null, answer_text: "根据 hash 定位", coverage_score: 35,
      effective_coverage_score: 72,
      ai_analysis: {
        semanticScore: 72, verdict: "partial", summary: "哈希定位正确，遗漏 equals。",
        coveredPoints: [{ index: 0, evidence: "提到了 hash" }],
        missingPoints: [{ index: 1, guidance: "补充 equals 语义" }],
        misconceptions: [], improvedAnswer: "hash 定位后，仍须使用 equals 判断键是否相等。",
      },
      matched_points: [{ index: 0, point: "hash 定位", weight: 20, matchedBy: "hash" }],
      missing_points: [{ index: 1, point: "equals 判断", weight: 5 }],
      mastery_before: 40, mastery_after: 55,
      created_at: "2026-09-10T08:00:00.000Z", updated_at: "2026-09-10T08:00:00.000Z",
    };
    const fake = new FakeSupabase({ ...cloudRows(), knowledge_attempts: [row] });
    const now = new Date("2026-09-11T08:00:00.000Z");
    const first = await loadCloudTrainingSnapshot(fake as never, "user-1", now);
    const refreshed = await loadCloudTrainingSnapshot(fake as never, "user-1", now);
    expect(first.knowledge.attempts).toHaveLength(1);
    expect(refreshed.knowledge.attempts).toHaveLength(1);
    expect(refreshed.knowledge.attempts[0].aiAnalysis?.semanticScore).toBe(72);
    expect(refreshed.knowledge.attempts[0].effectiveCoverageScore).toBe(72);
    const history = getKnowledgeRecallHistory(refreshed.knowledge.attempts, "question-1");
    expect(history.latest?.aiAnalysis?.missingPoints[0].guidance).toBe("补充 equals 语义");
    expect(history.hint).toContain("equals 判断");
  });

  it("maps knowledge evidence and keeps structured matched points", () => {
    const attempt = knowledgeAttemptFromRow({
      id: "attempt-2",
      user_id: "user-1",
      question_id: "question-1",
      mode: "recall",
      self_rating: null,
      answer_text: "哈希定位",
      coverage_score: 80,
      effective_coverage_score: null,
      ai_analysis: null,
      matched_points: [{ index: 0, point: "哈希", weight: 20, matchedBy: "哈希" }],
      missing_points: [],
      mastery_before: 55,
      mastery_after: 73,
      created_at: "2026-09-10T01:00:00.000Z",
      updated_at: "2026-09-10T01:00:00.000Z",
    });
    expect(attempt.matchedPoints[0]).toEqual({
      index: 0,
      point: "哈希",
      weight: 20,
      matchedBy: "哈希",
    });
    // 旧记录没有 effective_coverage_score，读取时必须回退为确定性覆盖率。
    expect(attempt.effectiveCoverageScore).toBe(80);
    expect(attempt.aiAnalysis).toBeNull();

    const state: UserKnowledgeState = {
      user_id: "user-1",
      question_id: "question-1",
      mastery: 73,
      attempt_count: 2,
      last_attempt_at: "2026-09-10T01:00:00.000Z",
      next_review_at: "2026-09-15T01:00:00.000Z",
      status: "learning",
      learn_count: 1,
      recall_count: 1,
      last_recall_at: "2026-09-10T01:00:00.000Z",
      last_recall_coverage_score: 80,
      created_at: "2026-09-09T01:00:00.000Z",
      updated_at: "2026-09-10T01:00:00.000Z",
    };
    expect(knowledgeStateFromRow(state)).toMatchObject({
      questionId: "question-1",
      attemptCount: 2,
      recallCount: 1,
    });
  });

  it("keeps start, complete, and knowledge writes inside authenticated SQL transactions", async () => {
    const sql = await readFile(
      resolve(
        process.cwd(),
        "supabase/migrations/202609090001_training_rpcs.sql",
      ),
      "utf8",
    );
    expect(sql).toContain("start_algorithm_training_attempt");
    expect(sql).toContain("complete_algorithm_training_attempt");
    expect(sql).toContain("record_knowledge_training_attempt");
    expect(sql.match(/security invoker/g)).toHaveLength(3);
    expect(sql.match(/auth\.uid\(\)/g)?.length).toBeGreaterThanOrEqual(3);
    expect(sql).toContain("and finished_at is null");
    expect(sql.match(/status in \('pending', 'in_progress'\)/g)).toHaveLength(2);
    expect(sql).toContain("pg_advisory_xact_lock");
    expect(sql).toContain("p_expected_attempt_count");
    expect(sql).toContain("grant execute on function");
  });

  it("keeps every table behind RLS and public catalogs authenticated-only", async () => {
    const sql = await readFile(
      resolve(
        process.cwd(),
        "supabase/migrations/202609080001_initial_schema.sql",
      ),
      "utf8",
    );
    const ownedTables = [
      "profiles",
      "algorithm_attempts",
      "user_algorithm_state",
      "knowledge_attempts",
      "user_knowledge_state",
      "daily_tasks",
    ];
    const catalogTables = [
      "algorithm_problems",
      "knowledge_topics",
      "knowledge_questions",
    ];
    for (const table of [...ownedTables, ...catalogTables]) {
      expect(sql).toContain(`alter table public.${table} enable row level security`);
    }
    for (const table of ownedTables) {
      expect(sql).toContain(`create policy ${table}_own_rows`);
    }
    for (const table of catalogTables) {
      expect(sql).toContain(`create policy ${table}_authenticated_read`);
    }
    expect(sql).not.toMatch(/\bto\s+anon\b/i);
  });
});
