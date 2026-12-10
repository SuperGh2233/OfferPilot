"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import {
  getAlgorithmTrainingDateKey,
  getTrainingDayStart,
  type AlgorithmDemoData,
  type LocalAlgorithmTask,
} from "@/lib/algorithm/demo-store";
import {
  type KnowledgeDemoData,
  type LocalKnowledgeTask,
} from "@/lib/knowledge/demo-store";
import { KnowledgeAbilityMap } from "@/components/dashboard/knowledge-ability-map";
import { DailyTrainingFocus } from "@/components/dashboard/daily-training-focus";
import { getDailyTrainingFocus } from "@/lib/progress/daily-focus";
import {
  KnowledgeLearningPath,
  type KnowledgeLearningPathItem,
} from "@/components/dashboard/knowledge-learning-path";
import { buildKnowledgeTopicDependencyGraph } from "@/lib/knowledge-graph/dependencies";
import { aggregateKnowledgeGraphMastery } from "@/lib/knowledge-graph/mastery";
import { buildKnowledgeGraph } from "@/lib/knowledge-graph/model";
import { evaluateKnowledgeTopicPath } from "@/lib/knowledge-graph/readiness";
import { calculateKnowledgeTopicMastery } from "@/lib/mastery/knowledge";
import {
  aggregateAlgorithmWeaknesses,
  type AlgorithmPlannerProblem,
} from "@/lib/planner/algorithm";
import type { KnowledgePlannerQuestion } from "@/lib/planner/knowledge";
import {
  type DemoProfile,
} from "@/lib/profile/demo-store";
import { isPlanPaused } from "@/lib/profile/pause";
import {
  calculateCyclePosition,
  calculateTrainingBacklog,
  calculateTrainingStreak,
  calculateWeeklyCompletion,
  flattenDailyTasks,
} from "@/lib/progress/summary";
import { useCloudTrainingSnapshot } from "@/lib/supabase/use-cloud-training";
import { loadDemoAlgorithmTraining, loadDemoKnowledgeTraining, subscribeDemoTraining } from "@/lib/demo/local-training";

type DashboardKnowledgeQuestion = KnowledgePlannerQuestion & {
  topicId: string;
};

type DashboardTopic = {
  id: string;
  name: string;
  category: string;
};

type Snapshot = {
  algorithmData: AlgorithmDemoData;
  algorithmTasks: LocalAlgorithmTask[];
  knowledgeData: KnowledgeDemoData;
  knowledgeTasks: LocalKnowledgeTask[];
  now: Date;
  profile: DemoProfile;
};

const MISTAKE_LABELS: Readonly<Record<string, string>> = {
  no_idea: "没有思路",
  wrong_idea: "思路错误",
  boundary: "边界条件",
  pointer: "指针操作",
  state: "状态设计",
  java_syntax: "Java 语法",
  java_api: "Java API",
  data_structure: "数据结构",
  complexity: "复杂度",
  careless: "粗心",
};

function taskCounts<T extends { status: string; taskType: string }>(
  tasks: readonly T[],
  newTaskType: string,
) {
  const completed = tasks.filter((task) => task.status === "completed").length;
  return {
    completed,
    newCount: tasks.filter((task) => task.taskType === newTaskType).length,
    reviewCount: tasks.filter((task) => task.taskType !== newTaskType).length,
    remaining: tasks.length - completed,
    total: tasks.length,
  };
}

export function DashboardOverview({
  algorithmProblems,
  demoMode,
  knowledgeQuestions,
  topics,
}: {
  algorithmProblems: readonly AlgorithmPlannerProblem[];
  demoMode: boolean;
  knowledgeQuestions: readonly DashboardKnowledgeQuestion[];
  topics: readonly DashboardTopic[];
}) {
  const [demoSnapshot, setDemoSnapshot] = useState<Snapshot | null>(null);
  const cloud = useCloudTrainingSnapshot(!demoMode);

  useEffect(() => {
    if (!demoMode) return;
    return subscribeDemoTraining(["algorithm", "knowledge"], () => {
      const now = new Date();
      const algorithm = loadDemoAlgorithmTraining(window.localStorage, algorithmProblems, now);
      const knowledge = loadDemoKnowledgeTraining(window.localStorage, knowledgeQuestions, now);
      setDemoSnapshot({
        algorithmData: algorithm.data,
        algorithmTasks: algorithm.tasks,
        knowledgeData: knowledge.data,
        knowledgeTasks: knowledge.tasks,
        now,
        profile: algorithm.profile,
      });
    });
  }, [algorithmProblems, demoMode, knowledgeQuestions]);

  const cloudSnapshot = useMemo<Snapshot | null>(() => {
    if (!cloud.snapshot) return null;
    const now = new Date();
    const date = getAlgorithmTrainingDateKey(now, cloud.snapshot.profile.timeZone);
    return {
      algorithmData: cloud.snapshot.algorithm,
      algorithmTasks: cloud.snapshot.algorithm.dailyTasks[date] ?? [],
      knowledgeData: cloud.snapshot.knowledge,
      knowledgeTasks: cloud.snapshot.knowledge.dailyTasks[date] ?? [],
      now,
      profile: cloud.snapshot.profile,
    };
  }, [cloud.snapshot]);
  const knowledgeGraph = useMemo(
    () => buildKnowledgeGraph(topics, knowledgeQuestions),
    [knowledgeQuestions, topics],
  );
  const dependencyGraph = useMemo(
    () => buildKnowledgeTopicDependencyGraph(topics),
    [topics],
  );
  const snapshot = demoMode ? demoSnapshot : cloudSnapshot;
  const retry = () => void cloud.refresh();

  if (!snapshot?.profile) {
    return (
      <div className="mt-5">
        <DailyTrainingFocus focus={null} error={cloud.error} onRetry={retry} />
      </div>
    );
  }

  const paused = isPlanPaused(snapshot.profile.pausePeriods ?? []);
  const algorithmCounts = taskCounts(snapshot.algorithmTasks.filter((task) => task.date >= snapshot.profile.planStartDate), "new");
  const knowledgeCounts = taskCounts(snapshot.knowledgeTasks.filter((task) => task.date >= snapshot.profile.planStartDate), "new");
  const algorithmStates = Object.values(snapshot.algorithmData.states);
  const algorithmMastery = algorithmStates.length === 0
    ? null
    : Math.round(
        algorithmStates.reduce((sum, state) => sum + state.mastery, 0) /
          algorithmStates.length,
      );
  const allTasks = [
    ...flattenDailyTasks(snapshot.algorithmData.dailyTasks),
    ...flattenDailyTasks(snapshot.knowledgeData.dailyTasks),
  ];
  const cycle = calculateCyclePosition(
    snapshot.profile.planStartDate,
    snapshot.now,
    snapshot.profile.timeZone,
    snapshot.profile.pausePeriods ?? [],
  );
  const weekly = calculateWeeklyCompletion({
    planStartDate: snapshot.profile.planStartDate,
    tasks: allTasks,
    today: snapshot.now,
    timeZone: snapshot.profile.timeZone,
    pausePeriods: snapshot.profile.pausePeriods ?? [],
  });
  const streak = calculateTrainingStreak(allTasks, snapshot.now, snapshot.profile.timeZone, snapshot.profile.pausePeriods ?? []);
  const algorithmWeaknesses = aggregateAlgorithmWeaknesses({
    attempts: snapshot.algorithmData.attempts.map((attempt) => ({
      mistakeTags: attempt.mistakeTags,
      aiWeaknessTags: attempt.aiAnalysis?.weaknessTags,
    })),
    limit: 4,
  });
  const questionsByTopic = new Map<string, DashboardKnowledgeQuestion[]>();
  for (const question of knowledgeQuestions) {
    const rows = questionsByTopic.get(question.topicId) ?? [];
    rows.push(question);
    questionsByTopic.set(question.topicId, rows);
  }
  const knowledgeWeaknesses = topics
    .map((topic) => {
      const questions = questionsByTopic.get(topic.id) ?? [];
      const attempted = questions.some(
        (question) => snapshot.knowledgeData.states[question.id]?.attemptCount > 0,
      );
      const mastery = calculateKnowledgeTopicMastery(questions.map((question) => ({
        importance: question.importance,
        mastery: snapshot.knowledgeData.states[question.id]?.mastery ?? null,
        questionType: question.questionType,
      })));
      return { ...topic, attempted, mastery };
    })
    .filter((topic) => topic.attempted)
    .sort((left, right) => left.mastery - right.mastery || left.name.localeCompare(right.name, "zh-CN"))
    .slice(0, 4);
  const algorithmLearnedCount = algorithmStates.filter((state) => state.attemptCount > 0).length;
  const coreKnowledgeQuestions = knowledgeQuestions.filter((question) => question.isCore6Weeks);
  const knowledgeLearnedCount = coreKnowledgeQuestions.filter(
    (question) => snapshot.knowledgeData.states[question.id]?.attemptCount > 0,
  ).length;
  const backlog = calculateTrainingBacklog({
    algorithmStates: Object.values(snapshot.algorithmData.states),
    knowledgeStates: Object.values(snapshot.knowledgeData.states),
    algorithmDailyTasks: snapshot.algorithmData.dailyTasks,
    knowledgeDailyTasks: snapshot.knowledgeData.dailyTasks,
    planStartDate: snapshot.profile.planStartDate,
    today: snapshot.now,
    timeZone: snapshot.profile.timeZone,
    pausePeriods: snapshot.profile.pausePeriods ?? [],
    dailyNewAlgorithmCount: snapshot.profile.dailyNewAlgorithmCount,
    dailyReviewAlgorithmCount: snapshot.profile.dailyReviewAlgorithmCount,
    dailyNewKnowledgeCount: snapshot.profile.dailyNewKnowledgeCount,
    dailyReviewKnowledgeCount: snapshot.profile.dailyReviewKnowledgeCount,
    algorithmLearnedCount,
    knowledgeLearnedCount,
    algorithmCatalogSize: algorithmProblems.length,
    knowledgeCatalogSize: coreKnowledgeQuestions.length,
  });
  const todayKey = getAlgorithmTrainingDateKey(snapshot.now, snapshot.profile.timeZone);
  const focus = getDailyTrainingFocus({
    todayKey,
    planStartDate: snapshot.profile.planStartDate,
    now: snapshot.now.getTime(),
    pauseStartedAt: paused ? Date.parse(getTrainingDayStart(snapshot.profile.pausePeriods.at(-1)!.start, snapshot.profile.timeZone)) : null,
    algorithm: {
      tasks: Object.values(snapshot.algorithmData.dailyTasks).flat().map((task) => ({ ...task, id: task.problemId })),
      states: Object.values(snapshot.algorithmData.states).map((state) => ({ ...state, id: state.problemId })),
      catalog: algorithmProblems.map((problem) => ({ id: problem.id, order: problem.orderIndex })),
    },
    knowledge: {
      tasks: Object.values(snapshot.knowledgeData.dailyTasks).flat().map((task) => ({ ...task, id: task.questionId })),
      states: Object.values(snapshot.knowledgeData.states).map((state) => ({ ...state, id: state.questionId })),
      catalog: knowledgeQuestions.map((question) => ({ id: question.id, order: question.sourceOrder })),
    },
  });
  const algorithmNewOwed = flattenDailyTasks(snapshot.algorithmData.dailyTasks).filter((task) =>
    task.date >= snapshot.profile.planStartDate && task.date < todayKey
    && task.taskType !== "review" && task.status !== "completed",
  ).length;
  const knowledgeNewOwed = flattenDailyTasks(snapshot.knowledgeData.dailyTasks).filter((task) =>
    task.date >= snapshot.profile.planStartDate && task.date < todayKey
    && task.taskType === "new" && task.status !== "completed",
  ).length;
  const hasBacklog = Object.entries(backlog).some(([key, count]) => key !== "missedTrainingDays" && count > 0);
  const knowledgeAbility = aggregateKnowledgeGraphMastery({
    graph: knowledgeGraph,
    questions: knowledgeQuestions.map((question) => ({
      id: question.id,
      importance: question.importance,
      questionType: question.questionType,
    })),
    states: Object.values(snapshot.knowledgeData.states),
  });
  const knowledgeCategoryAbility = knowledgeAbility.filter((node) => node.kind === "category");
  const knowledgeTopicAbility = knowledgeAbility.filter((node) => node.kind === "topic");
  const dependencyByTopicId = new Map(
    dependencyGraph.nodes.map((node) => [node.topicId, node]),
  );
  const topicById = new Map(topics.map((topic) => [topic.id, topic]));
  const coreTopicIds = new Set(
    knowledgeQuestions
      .filter((question) => question.isCore6Weeks && question.questionType === "main")
      .map((question) => question.topicId),
  );
  const pathStatus = evaluateKnowledgeTopicPath({
    topicIds: dependencyGraph.topologicalTopicIds,
    prerequisiteTopicIdsByTopic: new Map(
      dependencyGraph.nodes.map((node) => [node.topicId, node.prerequisiteTopicIds]),
    ),
    questions: knowledgeQuestions,
    states: Object.values(snapshot.knowledgeData.states),
  });
  const learningPathItems = pathStatus
    .filter((item) => coreTopicIds.has(item.topicId) && item.status !== "learned")
    .map<KnowledgeLearningPathItem>((item) => {
      const topic = topicById.get(item.topicId)!;
      const dependency = dependencyByTopicId.get(item.topicId)!;
      return {
        topicId: item.topicId,
        name: topic.name,
        category: topic.category,
        depth: dependency.depth,
        status: item.status === "blocked" ? "blocked" : "ready",
        missingPrerequisiteNames: item.missingPrerequisiteTopicIds
          .map((topicId) => topicById.get(topicId)?.name ?? topicId),
      };
    })
    .sort((left, right) =>
      Number(left.status === "blocked") - Number(right.status === "blocked")
      || left.depth - right.depth
      || left.name.localeCompare(right.name, "zh-CN"),
    );

  return (
    <div className="mt-8 space-y-6 sm:mt-10">
      <div className="grid gap-6 lg:grid-cols-12 lg:items-stretch">
        <div className="lg:col-span-7">
          <DailyTrainingFocus focus={focus} paused={paused} error={cloud.error} onRetry={retry} />
        </div>
        <aside aria-label="训练进度" className="flex flex-col gap-4 lg:col-span-5">
          <section className="rounded-3xl border bg-card p-6 shadow-sm">
            <p className="eyebrow">Progress</p>
            <dl className="mt-4 grid grid-cols-3 gap-3">
              <Metric label="训练周期" value={cycle.isFirstCycleComplete ? "持续复习" : `第 ${cycle.day} / 42 天`} />
              <Metric label="本周任务完成" value={`${weekly.completed} / ${weekly.total}`} />
              <Metric label="连续训练" value={`${streak} 天`} />
            </dl>
            <div className="mt-5 grid gap-3">
              <TrainingCard
                counts={algorithmCounts}
                detail={algorithmMastery === null ? "尚未训练" : `已训练题平均掌握度 ${algorithmMastery}%`}
                href="/algorithm"
                labels={["新题", "复习 / 强化"]}
                title="算法"
              />
              <TrainingCard
                counts={knowledgeCounts}
                href="/knowledge"
                labels={["新学", "复习"]}
                title="八股"
              />
            </div>
            <Link className="mt-4 inline-block text-sm font-medium text-primary underline underline-offset-4" href="/progress">
              查看完整进度
            </Link>
          </section>
          <Link className="group flex items-center justify-between gap-4 rounded-3xl bg-panel p-6 text-panel-foreground shadow-sm transition-transform focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:hover:-translate-y-0.5" href="/interview">
            <span>
              <span className="eyebrow block">Mock interview</span>
              <span className="mt-2 block font-serif text-2xl font-medium">开始模拟面试</span>
            </span>
            <span aria-hidden="true" className="text-2xl text-brand motion-safe:transition-transform motion-safe:group-hover:translate-x-1">→</span>
          </Link>
        </aside>
      </div>

      {hasBacklog ? (
        <DashboardDisclosure defaultOpen title="补做任务">
            <div className="grid gap-3 sm:grid-cols-3">
              <BacklogMetric label="漏训天数" value={`${backlog.missedTrainingDays} 天`} />
              <BacklogMetric
                label="待补新学进度"
                value={`算法 ${backlog.algorithmLearningGap} · 八股 ${backlog.knowledgeLearningGap}`}
              />
              <BacklogMetric
                label="逾期复习"
                value={`算法 ${backlog.algorithmOverdueReviews} · 八股 ${backlog.knowledgeOverdueReviews}`}
              />
            </div>

            {backlog.algorithmLeftoverTasks + backlog.knowledgeLeftoverTasks > 0 ? (
              <p className="text-sm text-muted-foreground">
                往日已安排但未完成的任务有 {backlog.algorithmLeftoverTasks + backlog.knowledgeLeftoverTasks} 项。
              </p>
            ) : null}

            <div className="flex flex-wrap gap-3 text-sm">
              {backlog.algorithmOverdueReviews > 0 ? (
                <Link className="underline underline-offset-4" href="/algorithm?filter=due#problems">复习逾期算法题</Link>
              ) : null}
              {backlog.knowledgeOverdueReviews > 0 ? (
                <Link className="underline underline-offset-4" href="/knowledge#due">复习逾期八股题</Link>
              ) : null}
              {algorithmNewOwed > 0 ? (
                <Link className="underline underline-offset-4" href="/algorithm?filter=backlog#problems">补做算法新题（{algorithmNewOwed}）</Link>
              ) : null}
              {knowledgeNewOwed > 0 ? (
                <Link className="underline underline-offset-4" href="/knowledge#backlog">补做八股新题（{knowledgeNewOwed}）</Link>
              ) : null}
            </div>
          </DashboardDisclosure>
      ) : null}

      <DashboardDisclosure title="学习路径与薄弱点">
          <KnowledgeLearningPath items={learningPathItems} />
          <KnowledgeAbilityMap categories={knowledgeCategoryAbility} topics={knowledgeTopicAbility} />
          <div className="grid gap-3 sm:grid-cols-2">
            <WeaknessCard title="算法薄弱点">
              {algorithmWeaknesses.length > 0 ? (
                algorithmWeaknesses.map((item) => (
                  <div className="flex items-center justify-between gap-3 border-b py-2 last:border-0" key={item.tag}>
                    <span className="text-sm font-medium">{MISTAKE_LABELS[item.tag] ?? item.tag}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">出现 {item.count} 次</span>
                  </div>
                ))
              ) : (
                <EmptyWeakness>完成带错误标签的算法训练后显示。</EmptyWeakness>
              )}
            </WeaknessCard>
            <WeaknessCard title="八股薄弱主题">
              {knowledgeWeaknesses.length > 0 ? (
                knowledgeWeaknesses.map((topic) => (
                  <div className="flex items-center justify-between gap-3 border-b py-2 last:border-0" key={topic.id}>
                    <div>
                      <p className="text-sm font-medium">{topic.name}</p>
                      <p className="text-xs text-muted-foreground">{topic.category}</p>
                    </div>
                    <span className="font-serif text-lg font-medium text-rose-700 dark:text-rose-400">{Math.round(topic.mastery)}%</span>
                  </div>
                ))
              ) : (
                <EmptyWeakness>完成一次八股学习或回忆后显示。</EmptyWeakness>
              )}
            </WeaknessCard>
          </div>
        </DashboardDisclosure>
    </div>
  );
}

function DashboardDisclosure({ children, defaultOpen = false, title }: { children: React.ReactNode; defaultOpen?: boolean; title: string }) {
  return (
    <details className="training-disclosure group overflow-hidden rounded-3xl border bg-card shadow-sm" open={defaultOpen}>
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 px-5 text-base font-medium transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring sm:px-6 [&::-webkit-details-marker]:hidden">
        {title}
        <span aria-hidden="true" className="mr-1 size-2 shrink-0 -translate-y-0.5 rotate-45 border-r border-b border-muted-foreground group-open:translate-y-0.5 group-open:rotate-[225deg] motion-safe:transition-transform" />
      </summary>
      <div className="space-y-5 px-5 pt-2 pb-6 sm:px-6">{children}</div>
    </details>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-serif text-base font-medium whitespace-nowrap tabular-nums sm:text-lg">{value}</dd>
    </div>
  );
}

function BacklogMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-secondary p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 font-serif text-base font-medium">{value}</p>
    </div>
  );
}

function TrainingCard({
  counts,
  detail,
  href,
  labels,
  title,
}: {
  counts: { completed: number; newCount: number; remaining: number; reviewCount: number; total: number };
  detail?: string;
  href: string;
  labels: readonly [string, string];
  title: string;
}) {
  return (
    <article className="rounded-2xl border bg-card px-4 py-4 sm:px-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-serif text-lg font-medium"><Link className="underline-offset-4 hover:underline" href={href}>{title}训练</Link></h3>
        <span className="text-xs text-muted-foreground">完成 {counts.completed} / {counts.total}</span>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        {labels[0]} {counts.newCount} · {labels[1]} {counts.reviewCount} · 剩余 {counts.remaining}
      </p>
      {detail ? <p className="mt-1 text-xs text-muted-foreground">{detail}</p> : null}
    </article>
  );
}

function WeaknessCard({ children, title }: { children: React.ReactNode; title: string }) {
  return (
    <article className="rounded-2xl border bg-card p-5">
      <h2 className="font-serif text-lg font-medium">{title}</h2>
      <div className="mt-3">{children}</div>
    </article>
  );
}

function EmptyWeakness({ children }: { children: React.ReactNode }) {
  return <p className="py-3 text-sm text-muted-foreground">{children}</p>;
}
