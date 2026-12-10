"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import {
  ALGORITHM_DEMO_CHANGED_EVENT,
  ALGORITHM_DEMO_USER_ID,
  calculateAlgorithmCurrentWeek,
  getAlgorithmTrainingDateKey,
  saveAlgorithmDemoData,
  type AlgorithmDemoData,
  type LocalAlgorithmTask,
  type StorageLike,
} from "@/lib/algorithm/demo-store";
import {
  importCompletedAlgorithmProblems,
  parseAlgorithmImport,
} from "@/lib/algorithm/import-progress";
import {
  toAlgorithmPlannerProblem,
  type AlgorithmCatalogProblem,
} from "@/lib/algorithm/catalog";
import { getTrainingStatusPresentation } from "@/lib/ui/training-status";
import { isReviewDue } from "@/lib/progress/summary";
import { useCloudTrainingSnapshot } from "@/lib/supabase/use-cloud-training";
import { importCloudAlgorithms } from "@/lib/supabase/training-client";
import { loadDemoAlgorithmTraining, subscribeDemoTraining } from "@/lib/demo/local-training";

type AlgorithmFilter =
  | "all"
  | "today"
  | "backlog"
  | "due"
  | "unlearned"
  | "mastered"
  | "weak";

type DemoSnapshot = {
  data: AlgorithmDemoData;
  tasks: LocalAlgorithmTask[];
  currentWeek: number;
  date: string;
  now: number;
  timeZone: string;
};

type AlgorithmListProps = {
  demoMode: boolean;
  initialFilter: "all" | "backlog" | "due" | "unlearned";
  problems: readonly AlgorithmCatalogProblem[];
  tags: readonly string[];
};

const FILTERS: readonly { key: AlgorithmFilter; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "today", label: "今日任务" },
  { key: "backlog", label: "往日待补" },
  { key: "due", label: "待复习" },
  { key: "unlearned", label: "未学习" },
  { key: "mastered", label: "已掌握" },
  { key: "weak", label: "薄弱" },
];

const DIFFICULTY_LABELS = {
  easy: "简单",
  medium: "中等",
  hard: "困难",
} as const;

const DIFFICULTY_STYLES = {
  easy: "bg-emerald-100 text-emerald-800 ring-emerald-600/20 dark:bg-emerald-950/60 dark:text-emerald-300",
  medium: "bg-amber-100 text-amber-800 ring-amber-600/20 dark:bg-amber-950/60 dark:text-amber-300",
  hard: "bg-rose-100 text-rose-800 ring-rose-600/20 dark:bg-rose-950/60 dark:text-rose-300",
} as const;

function getStorage(): StorageLike {
  return window.localStorage;
}

function getState(data: AlgorithmDemoData | null, problemId: string) {
  return data?.states[problemId];
}

function hasAttempted(data: AlgorithmDemoData | null, problemId: string) {
  const state = getState(data, problemId);
  return state !== undefined && state.attemptCount > 0;
}

function isAlgorithmDue(
  data: AlgorithmDemoData | null,
  problemId: string,
  now: number,
) {
  const state = getState(data, problemId);
  return state !== undefined && isReviewDue(state, now);
}

function isMastered(data: AlgorithmDemoData | null, problemId: string) {
  return getState(data, problemId)?.status === "mastered";
}

function isWeak(data: AlgorithmDemoData | null, problemId: string) {
  const state = getState(data, problemId);
  return state !== undefined && state.attemptCount > 0 && state.mastery < 60;
}

function formatReviewDate(value: string | null | undefined, now: number, timeZone: string) {
  if (!value) return "尚未安排";
  const timestamp = new Date(value).getTime();
  if (!Number.isFinite(timestamp)) return "日期待同步";
  if (timestamp <= now) return "已到期";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "short",
    day: "numeric",
    timeZone,
  }).format(new Date(timestamp));
}

function getCardStatus(
  data: AlgorithmDemoData | null,
  problemId: string,
  now: number,
) {
  const state = getState(data, problemId);
  if (!state || state.attemptCount === 0) {
    return getTrainingStatusPresentation("unlearned");
  }
  if (isAlgorithmDue(data, problemId, now)) {
    return getTrainingStatusPresentation("due");
  }
  if (state.status === "mastered") {
    return getTrainingStatusPresentation("mastered");
  }
  if (state.mastery < 60) {
    return getTrainingStatusPresentation("weak");
  }
  return getTrainingStatusPresentation("learning");
}

function getInitials(problem: AlgorithmCatalogProblem) {
  return `#${problem.leetcodeId}`;
}

export default function AlgorithmList({
  demoMode,
  initialFilter,
  problems,
  tags,
}: AlgorithmListProps) {
  const [filter, setFilter] = useState<AlgorithmFilter>(initialFilter);
  const [selectedTag, setSelectedTag] = useState("");
  const [demoSnapshot, setDemoSnapshot] = useState<DemoSnapshot | null>(null);
  const [importText, setImportText] = useState("");
  const [importing, setImporting] = useState(false);
  const [importMessage, setImportMessage] = useState<{
    kind: "error" | "success";
    text: string;
  } | null>(null);
  const cloud = useCloudTrainingSnapshot(!demoMode);

  useEffect(() => {
    if (!demoMode) return;
    const plannerProblems = problems.map(toAlgorithmPlannerProblem);
    return subscribeDemoTraining(["algorithm"], () => {
      const now = new Date();
      const { profile, ...ensured } = loadDemoAlgorithmTraining(getStorage(), plannerProblems, now);
      setDemoSnapshot({
        data: ensured.data,
        tasks: ensured.tasks,
        currentWeek: ensured.currentWeek,
        date: ensured.date,
        now: now.getTime(),
        timeZone: profile.timeZone,
      });
    });
  }, [demoMode, problems]);

  const cloudSnapshot = useMemo<DemoSnapshot | null>(() => {
    if (!cloud.snapshot) return null;
    const now = new Date();
    const date = getAlgorithmTrainingDateKey(now, cloud.snapshot.profile.timeZone);
    return {
      data: cloud.snapshot.algorithm,
      tasks: cloud.snapshot.algorithm.dailyTasks[date] ?? [],
      currentWeek: calculateAlgorithmCurrentWeek(
        cloud.snapshot.profile.planStartDate,
        now,
        cloud.snapshot.profile.timeZone,
      ),
      date,
      now: now.getTime(),
      timeZone: cloud.snapshot.profile.timeZone,
    };
  }, [cloud.snapshot]);
  const snapshot = demoMode ? demoSnapshot : cloudSnapshot;

  const data = snapshot?.data ?? null;
  const now = snapshot?.now ?? 0;
  const importPreview = useMemo(
    () => parseAlgorithmImport(importText, problems),
    [importText, problems],
  );
  const importableProblemIds = useMemo(
    () => importPreview.problemIds.filter((id) => !hasAttempted(data, id)),
    [data, importPreview.problemIds],
  );
  const todayTaskIds = useMemo(
    () => new Set((snapshot?.tasks ?? []).map((task) => task.problemId)),
    [snapshot?.tasks],
  );
  const backlogById = useMemo(() => new Map(
    Object.values(data?.dailyTasks ?? {}).flat().filter((task) =>
      task.date >= (data?.planStartDate ?? "")
      && task.date < (snapshot?.date ?? "")
      && task.taskType !== "review"
      && task.status !== "completed",
    ).map((task) => [task.problemId, task]),
  ), [data, snapshot?.date]);

  const filterCounts = useMemo(() => {
    const counts: Record<AlgorithmFilter, number> = {
      all: problems.length,
      today: todayTaskIds.size,
      backlog: backlogById.size,
      due: 0,
      unlearned: 0,
      mastered: 0,
      weak: 0,
    };

    for (const problem of problems) {
      if (isAlgorithmDue(data, problem.id, now)) counts.due += 1;
      if (!hasAttempted(data, problem.id)) counts.unlearned += 1;
      if (isMastered(data, problem.id)) counts.mastered += 1;
      if (isWeak(data, problem.id)) counts.weak += 1;
    }
    return counts;
  }, [backlogById, data, now, problems, todayTaskIds]);

  const visibleProblems = useMemo(() => {
    const visible = problems.filter((problem) => {
      const matchesFilter =
        filter === "all" ||
        (filter === "today" && todayTaskIds.has(problem.id)) ||
        (filter === "backlog" && backlogById.has(problem.id)) ||
        (filter === "due" && isAlgorithmDue(data, problem.id, now)) ||
        (filter === "unlearned" && !hasAttempted(data, problem.id)) ||
        (filter === "mastered" && isMastered(data, problem.id)) ||
        (filter === "weak" && isWeak(data, problem.id));
      const matchesTag = selectedTag === "" || problem.tags.includes(selectedTag);
      return matchesFilter && matchesTag;
    });
    return filter === "backlog" ? visible.sort((left, right) =>
      (backlogById.get(left.id)?.date ?? "").localeCompare(backlogById.get(right.id)?.date ?? "")) : visible;
  }, [backlogById, data, filter, now, problems, selectedTag, todayTaskIds]);

  const learnedCount = problems.filter((problem) => hasAttempted(data, problem.id)).length;
  const masteredCount = filterCounts.mastered;
  const dueCount = filterCounts.due;
  const todayCompletedCount = snapshot?.tasks.filter(
    (task) => task.status === "completed",
  ).length ?? 0;

  async function handleImport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || importableProblemIds.length === 0 || importing) return;
    setImporting(true);
    setImportMessage(null);
    try {
      let importedCount: number;
      let skippedCount: number;
      if (demoMode) {
        const result = importCompletedAlgorithmProblems({
          data,
          importedAt: new Date(),
          problemIds: importableProblemIds,
          userId: ALGORITHM_DEMO_USER_ID,
        });
        if (!saveAlgorithmDemoData(getStorage(), result.data)) {
          throw new Error("浏览器无法保存导入结果。");
        }
        importedCount = result.importedCount;
        skippedCount = importPreview.problemIds.length - importedCount;
        window.dispatchEvent(new Event(ALGORITHM_DEMO_CHANGED_EVENT));
      } else {
        const result = await importCloudAlgorithms(importableProblemIds);
        importedCount = result.importedCount;
        skippedCount = importPreview.problemIds.length - importedCount;
        cloud.setSnapshot(result.snapshot);
      }
      setImportText("");
      setImportMessage({
        kind: "success",
        text: `已导入 ${importedCount} 道题${skippedCount > 0 ? `，跳过 ${skippedCount} 道已有记录` : ""}；3 天后开始复习。`,
      });
    } catch (error) {
      setImportMessage({
        kind: "error",
        text: error instanceof Error ? error.message : "导入失败，请稍后重试。",
      });
    } finally {
      setImporting(false);
    }
  }

  return (
    <main className="min-h-screen">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-5 py-8 sm:px-8 sm:py-16">
        <header className="flex flex-col gap-4 pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <Link
                href="/dashboard"
                className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                ← Dashboard
              </Link>
              <span className="text-muted-foreground/40">/</span>
              <span className="eyebrow">Algorithm</span>
            </div>
            <h1 className="mt-4 text-3xl sm:text-5xl">
              Hot 100 算法训练
            </h1>
            <p className="mt-2 max-w-2xl text-base leading-7 text-muted-foreground">
              用一次短反馈记录真实掌握度，今天练什么由复习日期和薄弱标签决定。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
            <span className="rounded-full border px-3 py-1.5 text-muted-foreground">
              Hot 100 · 快照 2026-09-08
            </span>
            {demoMode ? (
              <span className="rounded-full bg-amber-100 px-3 py-1.5 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
                浏览器 Demo · 仅此浏览器
              </span>
            ) : (
              <span className="rounded-full bg-muted px-3 py-1.5 text-muted-foreground">
                持久数据库
              </span>
            )}
          </div>
        </header>

        {demoMode ? (
          <section className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200 sm:px-5">
            <p className="font-medium">浏览器演示模式</p>
            <p className="mt-1 text-amber-900/80 dark:text-amber-300/80">
              训练记录保存在浏览器 localStorage，刷新页面不会丢失；当前为第 {snapshot?.currentWeek ?? 1} 周，
              {snapshot ? `今日 ${snapshot.date} 已生成 ${snapshot.tasks.length} 个任务。` : "正在准备今日任务。"}
            </p>
          </section>
        ) : cloud.error ? (
          <section aria-live="assertive" className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300 sm:px-5">
            {cloud.error}
          </section>
        ) : (
          <section className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200 sm:px-5">
            {snapshot ? `数据库第 ${snapshot.currentWeek} 周 · 今日 ${snapshot.date} 已生成 ${snapshot.tasks.length} 个任务。` : "正在同步训练状态…"}
          </section>
        )}

        <div className="grid gap-8 lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start">
          <aside aria-label="筛选与统计" className="space-y-4 lg:sticky lg:top-[calc(var(--app-header-height)+1.5rem)] lg:max-h-[calc(100dvh-3rem)] lg:overflow-y-auto lg:pr-1">
            <section className="grid grid-cols-2 gap-3">
              <StatCard label="题库总数" value={problems.length} detail="官方 Hot 100" />
              <StatCard label="已开始" value={learnedCount} detail={`${problems.length ? Math.round((learnedCount / problems.length) * 100) : 0}% 已学习`} />
              <StatCard label="已掌握" value={masteredCount} detail="高分且完成间隔复刷" />
              <StatCard label="待复习" value={dueCount} detail={`今日完成 ${todayCompletedCount}/${snapshot?.tasks.length ?? 0}`} />
            </section>

            <section className="scroll-mt-20 rounded-3xl border bg-card p-5 shadow-sm sm:p-6" id="problems">
              <div className="flex flex-col gap-4">
                <div className="flex flex-wrap gap-2" aria-label="训练状态筛选">
                  {FILTERS.map((item) => {
                    const selected = item.key === filter;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setFilter(item.key)}
                        className={`rounded-full px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
                          selected
                            ? "bg-primary text-primary-foreground"
                            : "bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground"
                        }`}
                      >
                        {item.label}
                        <span className={`ml-1.5 ${selected ? "text-primary-foreground/90" : "text-muted-foreground"}`}>
                          {filterCounts[item.key]}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-stretch">
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <span className="shrink-0 font-medium text-foreground">算法标签</span>
                    <select
                      value={selectedTag}
                      onChange={(event) => setSelectedTag(event.target.value)}
                      className="min-w-0 rounded-xl border bg-background px-3.5 py-2 text-sm text-foreground outline-none transition lg:flex-1"
                      aria-label="按算法标签筛选"
                    >
                      <option value="">全部标签</option>
                      {tags.map((tag) => (
                        <option key={tag} value={tag}>
                          {tag}
                        </option>
                      ))}
                    </select>
                  </label>
                  <p className="text-sm text-muted-foreground">
                    显示 {visibleProblems.length} / {problems.length} 道题
                    {selectedTag ? ` · 标签：${selectedTag}` : ""}
                  </p>
                </div>
              </div>
            </section>

            <details className="rounded-3xl border bg-card shadow-sm">
              <summary className="cursor-pointer px-5 py-5 text-lg font-medium marker:text-brand sm:px-7">
                导入做过的题
              </summary>
              <form onSubmit={handleImport} className="border-t px-5 py-5 sm:px-7">
                <label htmlFor="algorithm-import" className="text-sm font-medium">
                  每行粘贴一道题
                </label>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">
                  支持题号、[题号]题名或 LeetCode 题目链接。导入后不会直接判定为掌握，也不会覆盖现有训练记录。
                </p>
                <textarea
                  id="algorithm-import"
                  value={importText}
                  onChange={(event) => {
                    setImportText(event.target.value);
                    setImportMessage(null);
                  }}
                  rows={5}
                  placeholder={"1\n[49]字母异位词分组\nhttps://leetcode.cn/problems/longest-substring-without-repeating-characters/"}
                  className="mt-3 w-full resize-y rounded-2xl border bg-background px-4 py-3 font-mono text-sm leading-6 outline-none transition"
                />
                <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-muted-foreground">
                    已识别 {importPreview.problemIds.length} 道 · 可导入 {importableProblemIds.length} 道
                    {importPreview.unmatchedEntries.length > 0
                      ? ` · ${importPreview.unmatchedEntries.length} 项未匹配`
                      : ""}
                  </p>
                  <button
                    type="submit"
                    disabled={!data || importableProblemIds.length === 0 || importing}
                    className="rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-sm transition hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {importing ? "正在导入…" : `确认导入 ${importableProblemIds.length} 道`}
                  </button>
                </div>
                {importMessage ? (
                  <p
                    aria-live="polite"
                    className={`mt-3 text-sm ${importMessage.kind === "success" ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300"}`}
                  >
                    {importMessage.text}
                  </p>
                ) : null}
              </form>
            </details>

          </aside>
          <div className="min-w-0">
            {visibleProblems.length === 0 ? (
              <section className="rounded-3xl border border-dashed bg-card px-6 py-16 text-center">
                <p className="font-serif text-2xl font-medium">这个筛选下还没有题目</p>
                <p className="mt-2 text-sm text-muted-foreground">
                  {filter === "today"
                    ? "今天的任务已经完成，或者计划还没有生成任务。"
                    : "换一个筛选条件，继续浏览 Hot 100。"}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setFilter("all");
                    setSelectedTag("");
                  }}
                  className="mt-6 rounded-full bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  查看全部题目
                </button>
              </section>
            ) : (
              <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Hot 100 题目列表">
                {visibleProblems.map((problem) => (
                  <AlgorithmCard
                    backlogTask={backlogById.get(problem.id)}
                    key={problem.id}
                    problem={problem}
                    data={data}
                    isToday={todayTaskIds.has(problem.id)}
                    now={now}
                    timeZone={snapshot?.timeZone ?? "Asia/Shanghai"}
                  />
                ))}
              </section>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}

function StatCard({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div className="rounded-3xl border bg-card px-5 py-5 shadow-sm sm:px-6">
      <p className="eyebrow !text-muted-foreground">{label}</p>
      <p className="mt-3 font-serif text-4xl font-medium">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function AlgorithmCard({
  backlogTask,
  data,
  isToday,
  now,
  problem,
  timeZone,
}: {
  backlogTask?: LocalAlgorithmTask;
  data: AlgorithmDemoData | null;
  isToday: boolean;
  now: number;
  problem: AlgorithmCatalogProblem;
  timeZone: string;
}) {
  const state = getState(data, problem.id);
  const status = getCardStatus(data, problem.id, now);
  const mastery = state?.mastery;
  const progressWidth = Math.max(0, Math.min(100, mastery ?? 0));

  return (
    <Link
      href={`/algorithm/${problem.id}`}
      className="group flex min-h-56 flex-col rounded-3xl border bg-card p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-brand/60 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 font-mono text-sm font-semibold text-muted-foreground">
            {getInitials(problem)}
          </span>
          <span className={`rounded-full px-2 py-1 text-xs font-medium ring-1 ring-inset ${DIFFICULTY_STYLES[problem.difficulty]}`}>
            {DIFFICULTY_LABELS[problem.difficulty]}
          </span>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-1 text-xs font-medium ${status.className}`}>
          {status.label}
        </span>
      </div>

      <h2 className="mt-4 line-clamp-2 font-serif text-xl leading-7 font-medium group-hover:text-primary">
        {problem.title}
      </h2>
      <p className="mt-1 line-clamp-1 text-sm text-muted-foreground">{problem.titleEn}</p>
      {backlogTask ? <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-300">{backlogTask.date} · {backlogTask.backfilled ? "补排" : "原定任务"}</p> : null}

      <div className="mt-4 flex flex-wrap gap-1.5">
        {problem.tags.slice(0, 3).map((tag) => (
          <span key={tag} className="rounded-full bg-secondary px-2.5 py-1 text-xs text-muted-foreground">
            {tag}
          </span>
        ))}
        {problem.tags.length > 3 ? (
          <span className="rounded-full bg-secondary/60 px-2.5 py-1 text-xs text-muted-foreground/70">
            +{problem.tags.length - 3}
          </span>
        ) : null}
      </div>

      <div className="mt-auto pt-5">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="text-muted-foreground">掌握度</span>
          <span className="font-serif text-sm font-medium">{mastery === undefined ? "—" : `${Math.round(mastery)}%`}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div
            className={`h-full rounded-full transition-all ${status.label === "已掌握" ? "bg-emerald-500" : status.label === "薄弱" ? "bg-rose-500" : status.label === "待复习" ? "bg-amber-500" : "bg-muted-foreground"}`}
            style={{ width: `${progressWidth}%` }}
          />
        </div>
        <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span>训练 {state?.attemptCount ?? 0} 次</span>
          <span>
            {isToday ? "今日任务" : `下次复习：${formatReviewDate(state?.nextReviewAt, now, timeZone)}`}
          </span>
        </div>
      </div>
    </Link>
  );
}
