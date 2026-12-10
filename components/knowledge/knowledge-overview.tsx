"use client";

import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { KnowledgeCatalogBrowser } from "./knowledge-catalog-browser";

import {
  ALGORITHM_DEMO_TIME_ZONE,
  calculateAlgorithmCurrentWeek,
  getAlgorithmTrainingDateKey,
  getTrainingDayStart,
} from "@/lib/algorithm/demo-store";
import type { KnowledgeCatalogTopic } from "@/lib/knowledge/catalog";
import {
  type KnowledgeDemoData,
  type LocalKnowledgeTask,
} from "@/lib/knowledge/demo-store";
import { calculateKnowledgeTopicMastery } from "@/lib/mastery/knowledge";
import type { KnowledgePlannerQuestion } from "@/lib/planner/knowledge";
import { isReviewDue } from "@/lib/progress/summary";
import { useCloudTrainingSnapshot } from "@/lib/supabase/use-cloud-training";
import { isPlanPaused } from "@/lib/profile/pause";
import { loadDemoKnowledgeTraining, subscribeDemoTraining } from "@/lib/demo/local-training";

export type KnowledgeOverviewQuestion = {
  id: string;
  topicId: string;
  question: string;
  questionType: "main" | "follow_up";
  importance: number;
  isCore6Weeks: boolean;
};

type Snapshot = {
  data: KnowledgeDemoData;
  tasks: LocalKnowledgeTask[];
  currentWeek: number;
  date: string;
  now: number;
  timeZone: string;
  pauseStartedAt: number | null;
};

const CATEGORY_ORDER = ["Java基础", "Java集合", "Java并发", "JVM", "Spring", "MySQL", "Redis"];

function isDue(data: Pick<KnowledgeDemoData, "states"> | null, questionId: string, now: number, pauseStartedAt: number | null = null) {
  const state = data?.states[questionId];
  return state !== undefined && isReviewDue(state, now, pauseStartedAt);
}

function getDueKnowledgeQuestions(
  questions: readonly KnowledgeOverviewQuestion[],
  data: Pick<KnowledgeDemoData, "states"> | null,
  now: number,
  pauseStartedAt: number | null,
) {
  if (!data) return [];
  return questions.filter((question) => isDue(data, question.id, now, pauseStartedAt)).sort((left, right) =>
    new Date(data.states[left.id].nextReviewAt).getTime()
    - new Date(data.states[right.id].nextReviewAt).getTime(),
  );
}

function formatReview(value: string | undefined, now: number, timeZone: string, pauseStartedAt: number | null) {
  if (!value) return "尚未学习";
  const date = new Date(value);
  if (date.getTime() <= now && pauseStartedAt !== null && date.getTime() >= pauseStartedAt) return "恢复后复习";
  if (date.getTime() <= now) return "已到期";
  return new Intl.DateTimeFormat("zh-CN", {
    day: "numeric",
    month: "short",
    timeZone,
  }).format(date);
}

export function KnowledgeOverview({
  demoMode,
  plannerQuestions,
  questions,
  topics,
}: {
  demoMode: boolean;
  plannerQuestions: readonly KnowledgePlannerQuestion[];
  questions: readonly KnowledgeOverviewQuestion[];
  topics: readonly KnowledgeCatalogTopic[];
}) {
  const categories = useMemo(
    () => [...new Set(topics.map((topic) => topic.category))].sort((left, right) => {
      const leftIndex = CATEGORY_ORDER.indexOf(left);
      const rightIndex = CATEGORY_ORDER.indexOf(right);
      return (leftIndex === -1 ? CATEGORY_ORDER.length : leftIndex)
        - (rightIndex === -1 ? CATEGORY_ORDER.length : rightIndex);
    }),
    [topics],
  );
  const [category, setCategory] = useState(categories[0] ?? "全部");
  const [demoSnapshot, setDemoSnapshot] = useState<Snapshot | null>(null);
  const cloud = useCloudTrainingSnapshot(!demoMode);

  useEffect(() => {
    if (!demoMode) return;
    return subscribeDemoTraining(["knowledge"], () => {
      const now = new Date();
      const { profile, ...ensured } = loadDemoKnowledgeTraining(window.localStorage, plannerQuestions, now);
      setDemoSnapshot({
        data: ensured.data,
        tasks: ensured.tasks,
        currentWeek: ensured.currentWeek,
        date: ensured.date,
        now: now.getTime(),
        timeZone: profile.timeZone,
        pauseStartedAt: isPlanPaused(profile.pausePeriods) ? Date.parse(getTrainingDayStart(profile.pausePeriods.at(-1)!.start, profile.timeZone)) : null,
      });
    });
  }, [demoMode, plannerQuestions]);

  const cloudSnapshot = useMemo<Snapshot | null>(() => {
    if (!cloud.snapshot) return null;
    const now = new Date();
    const date = getAlgorithmTrainingDateKey(now, cloud.snapshot.profile.timeZone);
    return {
      data: cloud.snapshot.knowledge,
      tasks: cloud.snapshot.knowledge.dailyTasks[date] ?? [],
      currentWeek: calculateAlgorithmCurrentWeek(
        cloud.snapshot.profile.planStartDate,
        now,
        cloud.snapshot.profile.timeZone,
      ),
      date,
      now: now.getTime(),
      timeZone: cloud.snapshot.profile.timeZone,
      pauseStartedAt: isPlanPaused(cloud.snapshot.profile.pausePeriods) ? Date.parse(getTrainingDayStart(cloud.snapshot.profile.pausePeriods.at(-1)!.start, cloud.snapshot.profile.timeZone)) : null,
    };
  }, [cloud.snapshot]);
  const snapshot = demoMode ? demoSnapshot : cloudSnapshot;

  const data = snapshot?.data ?? null;
  const now = snapshot?.now ?? 0;
  const questionsByTopic = useMemo(() => {
    const result = new Map<string, KnowledgeOverviewQuestion[]>();
    for (const question of questions) {
      const rows = result.get(question.topicId) ?? [];
      rows.push(question);
      result.set(question.topicId, rows);
    }
    return result;
  }, [questions]);
  const questionById = useMemo(
    () => new Map(questions.map((question) => [question.id, question])),
    [questions],
  );
  const visibleTopics = category === "全部"
    ? topics
    : topics.filter((topic) => topic.category === category);
  const learnedCount = questions.filter((question) =>
    question.questionType === "main" && (data?.states[question.id]?.attemptCount ?? 0) > 0,
  ).length;
  const masteredCount = Object.values(data?.states ?? {}).filter(
    (state) => state.status === "mastered",
  ).length;
  const pauseStartedAt = snapshot?.pauseStartedAt ?? null;
  const dueQuestions = getDueKnowledgeQuestions(questions, data, now, pauseStartedAt);
  const dueCount = dueQuestions.length;
  const backlogTasks = Object.values(data?.dailyTasks ?? {}).flat().filter((task) =>
    task.date >= (data?.planStartDate ?? "")
    && task.date < (snapshot?.date ?? "")
    && task.taskType === "new"
    && task.status !== "completed",
  ).sort((left, right) => left.date.localeCompare(right.date) || left.sortOrder - right.sortOrder);
  const completedToday = snapshot?.tasks.filter((task) => task.status === "completed").length ?? 0;

  return (
    <main className="min-h-screen">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-5 py-8 sm:px-8 sm:py-16">
        <header className="flex flex-col gap-4 pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Link className="text-sm font-medium text-muted-foreground hover:text-foreground" href="/dashboard">
              ← Dashboard
            </Link>
            <p className="eyebrow mt-4">Knowledge</p>
            <h1 className="mt-2 text-3xl sm:text-5xl">八股主动回忆</h1>
            <p className="mt-3 max-w-2xl text-base leading-7 text-muted-foreground">
              先学习关键结论，再用自己的话回忆；关键词覆盖与可选 AI 复核分别保存，改述可能被关键词检测漏计。
            </p>
          </div>
          <span className={demoMode ? "w-fit rounded-full bg-amber-100 px-3 py-1.5 text-xs font-medium text-amber-900 dark:bg-amber-950/60 dark:text-amber-300" : "w-fit text-xs text-muted-foreground"}>
            {demoMode ? "浏览器 Demo · 仅此浏览器" : "持久数据库"}
          </span>
        </header>

        <div className="grid gap-8 lg:grid-cols-[17rem_minmax(0,1fr)] lg:items-start">
          <aside aria-label="学习概览" className="space-y-4 lg:sticky lg:top-[calc(var(--app-header-height)+1.5rem)]">
            <section className="grid grid-cols-2 gap-3">
              <Stat label="Topic" value={topics.length} detail="完整八股目录" />
              <Stat label="已学习主问题" value={learnedCount} detail="共 394 道主问题" />
              <Stat label="已掌握" value={masteredCount} detail="至少一次 Recall" />
              <Stat label="待复习" value={dueCount} detail="next review 已到期" />
            </section>

            <section className={`rounded-2xl border px-5 py-4 text-sm ${demoMode ? "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200" : cloud.error ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300" : "bg-card text-muted-foreground"}`}>
              {cloud.error ?? `第 ${snapshot?.currentWeek ?? 1} 周 · ${snapshot?.date ?? "正在同步"} · 今日完成 ${completedToday}/${snapshot?.tasks.length ?? 0}`}
            </section>

          </aside>
          <div className="min-w-0 space-y-8">
            <section className="rounded-3xl border bg-card p-6 shadow-sm sm:p-7">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-2xl font-medium">今日 Knowledge</h2>
                  <p className="mt-1 text-sm text-muted-foreground">默认 3 个新学 + 3 个到期复习</p>
                </div>
                <span className="text-sm text-muted-foreground">{snapshot?.tasks.length ?? 0} 项</span>
              </div>
              <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {(snapshot?.tasks.length ?? 0) === 0 ? (
                  <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground sm:col-span-2 lg:col-span-3">
                    今天没有待完成任务。到期复习出现后会自动加入这里。
                  </p>
                ) : (snapshot?.tasks ?? []).map((task) => {
                  const question = questionById.get(task.questionId);
                  if (!question) return null;
                  return (
                    <Link
                      className="rounded-2xl border bg-secondary/40 p-4 transition hover:border-brand/60 hover:bg-card hover:shadow-sm"
                      href={`/knowledge/${question.id}`}
                      key={question.id}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-muted-foreground">{task.taskType === "new" ? "新学" : "复习"}</span>
                        <span className={task.status === "completed" ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}>
                          {task.status === "completed" ? "已完成" : "待完成"}
                        </span>
                      </div>
                      <p className="mt-2 line-clamp-2 text-sm font-medium leading-6">{question.question}</p>
                    </Link>
                  );
                })}
              </div>
            </section>

            <section className="scroll-mt-20 rounded-3xl border bg-card p-6 shadow-sm sm:p-7" id="due">
              <h2 className="text-2xl font-medium">全部到期复习 · {dueCount} 道</h2>
              <p className="mt-1 text-sm text-muted-foreground">这里包含未排入今日配额的到期题，可按需继续复习。</p>
              <div className="mt-4 grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2">
                {dueQuestions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">目前没有到期题。</p>
                ) : dueQuestions.map((question) => (
                  <Link
                    className="rounded-xl border p-3 text-sm font-medium leading-6 hover:border-ring hover:bg-muted"
                    href={`/knowledge/${question.id}`}
                    key={question.id}
                  >
                    {question.question}
                  </Link>
                ))}
              </div>
            </section>

            <section className="scroll-mt-20 rounded-3xl border bg-card p-6 shadow-sm sm:p-7" id="backlog">
              <h2 className="text-2xl font-medium">往日待补新学 · {backlogTasks.length} 道</h2>
              <p className="mt-1 text-sm text-muted-foreground">按原训练日期排列；“补排”表示漏训当日没有生成任务，回来后才分配。</p>
              <div className="mt-4 grid max-h-80 gap-2 overflow-y-auto sm:grid-cols-2">
                {backlogTasks.length === 0 ? (
                  <p className="text-sm text-muted-foreground">没有往日待补新学题。</p>
                ) : backlogTasks.map((task) => (
                  <Link
                    className="rounded-xl border p-3 text-sm font-medium leading-6 hover:border-ring hover:bg-muted"
                    href={`/knowledge/${task.questionId}`}
                    key={`${task.date}-${task.questionId}`}
                  >
                    <span className="block text-xs text-muted-foreground">{task.date} · {task.backfilled ? "补排" : "原定任务"}</span>
                    {questionById.get(task.questionId)?.question ?? "题目不可用"}
                  </Link>
                ))}
              </div>
            </section>

            <Suspense fallback={<p className="text-sm text-muted-foreground">正在加载题库检索…</p>}>
              <KnowledgeCatalogBrowser questions={questions} topics={topics} data={data} now={now} pauseStartedAt={pauseStartedAt} />
            </Suspense>

            <details className="rounded-3xl border bg-card p-6 sm:p-7">
              <summary className="cursor-pointer text-lg font-medium marker:text-brand">按主题查看学习进度</summary>
            <section className="mt-4">
              <div className="flex flex-wrap gap-2" aria-label="八股分类">
                {["全部", ...categories].map((item) => (
                  <button
                    aria-pressed={category === item}
                    className={`rounded-full px-4 py-2 text-sm font-medium transition-colors ${category === item ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground hover:bg-accent hover:text-foreground"}`}
                    key={item}
                    onClick={() => setCategory(item)}
                    type="button"
                  >
                    {item}
                  </button>
                ))}
              </div>
              <div className="mt-4 grid gap-3 lg:grid-cols-2">
                {visibleTopics.map((topic) => {
                  const topicQuestions = questionsByTopic.get(topic.id) ?? [];
                  return (
                    <TopicCard
                      data={data}
                      key={topic.id}
                      now={now}
                      pauseStartedAt={pauseStartedAt}
                      questions={topicQuestions}
                      timeZone={snapshot?.timeZone ?? ALGORITHM_DEMO_TIME_ZONE}
                      topic={topic}
                    />
                  );
                })}
              </div>
            </section>
            </details>
          </div>
        </div>
      </div>
    </main>
  );
}

function Stat({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div className="rounded-3xl border bg-card px-5 py-5 shadow-sm">
      <p className="eyebrow !text-muted-foreground">{label}</p>
      <p className="mt-3 font-serif text-4xl font-medium">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

function TopicCard({
  data,
  now,
  pauseStartedAt,
  questions,
  timeZone,
  topic,
}: {
  data: KnowledgeDemoData | null;
  now: number;
  pauseStartedAt: number | null;
  questions: readonly KnowledgeOverviewQuestion[];
  timeZone: string;
  topic: KnowledgeCatalogTopic;
}) {
  const mainQuestions = questions.filter(({ questionType }) => questionType === "main");
  const learned = mainQuestions.filter((question) => data?.states[question.id]).length;
  const due = questions.filter((question) => isDue(data, question.id, now, pauseStartedAt)).length;
  const mastery = calculateKnowledgeTopicMastery(questions.map((question) => ({
    mastery: data?.states[question.id]?.mastery ?? null,
    importance: question.importance,
    questionType: question.questionType,
  })));

  return (
    <details className="group rounded-3xl border bg-card p-6 shadow-sm">
      <summary className="cursor-pointer list-none">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-muted-foreground">{topic.category}</p>
            <h2 className="mt-1 font-serif text-xl font-medium">{topic.name}</h2>
          </div>
          <span className="rounded-full bg-brand/12 px-2.5 py-1 text-xs font-medium text-primary">{Math.round(mastery)}%</span>
        </div>
        <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-brand" style={{ width: `${mastery}%` }} />
        </div>
        <div className="mt-3 flex justify-between text-xs text-muted-foreground">
          <span>{learned}/{mainQuestions.length} 已学习</span>
          <span>{due > 0 ? `${due} 道待复习` : "查看问题 ↓"}</span>
        </div>
      </summary>
      <div className="mt-4 max-h-72 space-y-2 overflow-y-auto border-t pt-4">
        {mainQuestions.map((question) => (
          <Link
            className="flex items-start justify-between gap-3 rounded-lg px-3 py-2 text-sm hover:bg-muted"
            href={`/knowledge/${question.id}`}
            key={question.id}
            prefetch={false}
          >
            <span className="leading-5">{question.question}</span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {formatReview(
                data?.states[question.id]?.nextReviewAt,
                now,
                timeZone,
                pauseStartedAt,
              )}
            </span>
          </Link>
        ))}
      </div>
    </details>
  );
}
