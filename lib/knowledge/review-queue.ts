import type { KnowledgeDemoData } from "./demo-store";

export type ReviewCardMode = "learn" | "recall";
export type ReviewCardSource = "today" | "backlog" | "due";

export type ReviewQueueItem = {
  questionId: string;
  mode: ReviewCardMode;
  source: ReviewCardSource;
};

/**
 * Orders the mobile review deck: today's unfinished Knowledge tasks, then older
 * backlog (oldest first), then items whose review came due without a task.
 * A question never seen before is learned; anything with a state is recalled.
 * While paused, only reviews due before the pause boundary are offered.
 */
export function buildKnowledgeReviewQueue({
  data,
  todayKey,
  now,
  pauseStartedAt = null,
}: {
  data: KnowledgeDemoData;
  todayKey: string;
  now: number;
  pauseStartedAt?: number | null;
}): ReviewQueueItem[] {
  const queue: ReviewQueueItem[] = [];
  const seen = new Set<string>();
  const modeFor = (questionId: string): ReviewCardMode => (data.states[questionId] ? "recall" : "learn");

  const tasks = Object.values(data.dailyTasks)
    .flat()
    .filter((task) => task.status !== "completed" && task.date <= todayKey && task.date >= data.planStartDate)
    .sort((left, right) => {
      const leftToday = left.date === todayKey ? 0 : 1;
      const rightToday = right.date === todayKey ? 0 : 1;
      return leftToday - rightToday
        || left.date.localeCompare(right.date)
        || left.sortOrder - right.sortOrder
        || left.questionId.localeCompare(right.questionId);
    });
  for (const task of tasks) {
    if (seen.has(task.questionId)) continue;
    seen.add(task.questionId);
    queue.push({
      questionId: task.questionId,
      mode: modeFor(task.questionId),
      source: task.date === todayKey ? "today" : "backlog",
    });
  }

  const dueBefore = pauseStartedAt ?? now;
  const due = Object.values(data.states)
    .filter((state) => {
      if (seen.has(state.questionId) || state.attemptCount <= 0) return false;
      const dueAt = Date.parse(state.nextReviewAt);
      return Number.isFinite(dueAt) && (pauseStartedAt === null ? dueAt <= dueBefore : dueAt < dueBefore);
    })
    .sort((left, right) => Date.parse(left.nextReviewAt) - Date.parse(right.nextReviewAt)
      || left.questionId.localeCompare(right.questionId));
  for (const state of due) {
    queue.push({ questionId: state.questionId, mode: "recall", source: "due" });
  }
  return queue;
}

/** Earliest future review, for the "all done" screen. */
export function nextKnowledgeReviewAt(data: KnowledgeDemoData, now: number): string | null {
  let next: number | null = null;
  for (const state of Object.values(data.states)) {
    const dueAt = Date.parse(state.nextReviewAt);
    if (Number.isFinite(dueAt) && dueAt > now && (next === null || dueAt < next)) next = dueAt;
  }
  return next === null ? null : new Date(next).toISOString();
}
