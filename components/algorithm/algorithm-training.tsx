"use client";

import { aiRequestHeaders } from "@/lib/ai/personal-key-client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  ALGORITHM_DEMO_CHANGED_EVENT,
  ALGORITHM_DEMO_TIME_ZONE,
  attachDemoAlgorithmAnalysis,
  cancelDemoAlgorithmAttempt,
  completeDemoAlgorithmAttempt,
  getAlgorithmTrainingDateKey,
  getTrainingDayStart,
  saveAlgorithmDemoData,
  startDemoAlgorithmAttempt,
  type AlgorithmDemoData,
} from "@/lib/algorithm/demo-store";
import type {
  AlgorithmStatePayload,
  CompleteAlgorithmAttemptResult,
} from "@/lib/algorithm/attempts";
import type { AlgorithmPlannerProblem } from "@/lib/planner/algorithm";
import {
  nextTrainingTaskLabel,
  selectNextTrainingTask,
} from "@/lib/progress/next-task";
import { isPlanPaused, type PlanPausePeriod } from "@/lib/profile/pause";
import type {
  AlgorithmIndependence,
  AlgorithmMistakeTag,
  AlgorithmResult,
} from "@/lib/mastery/algorithm";
import type { AlgorithmTrainingProblem } from "@/lib/algorithm/catalog";
import { computeTabIndent } from "@/lib/editor/tab-indent";
import { parseAlgorithmCodeAnalysis } from "@/lib/ai/code-analysis";
import {
  cancelCloudAttempt,
  completeCloudAttempt,
  saveCloudAlgorithmAnalysis,
  startCloudAttempt,
} from "@/lib/supabase/training-client";
import type { CloudTrainingSnapshot } from "@/lib/supabase/training";
import { useCloudTrainingSnapshot } from "@/lib/supabase/use-cloud-training";
import { fetchJson } from "@/lib/http/fetch-json";
import { loadDemoAlgorithmTraining, subscribeDemoTraining } from "@/lib/demo/local-training";
import { AlgorithmFeedbackForm, formatDuration } from "@/components/algorithm/algorithm-feedback-form";
import { CodeAnalysisPanel, Metric } from "@/components/algorithm/code-analysis-panel";

type TrainingMode = "idle" | "timing" | "feedback" | "complete";

const CODE_DRAFT_PREFIX = "offerpilot:algorithm-code-draft:";

function codeDraftKey(attemptId: string) {
  return `${CODE_DRAFT_PREFIX}${attemptId}`;
}

function clearCodeDraft(attemptId: string) {
  try {
    window.localStorage.removeItem(codeDraftKey(attemptId));
  } catch {
    // The completed attempt is already durable; stale local drafts are harmless.
  }
}

function saveCodeDraft(attemptId: string, code: string) {
  try {
    window.localStorage.setItem(codeDraftKey(attemptId), code);
    return true;
  } catch {
    return false;
  }
}


function formatDate(value: string | null, timeZone: string) {
  if (!value) return "—";

  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";

  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone,
  }).format(date);
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "保存失败，请稍后再试。";
}

function trainingStateLabel(state: AlgorithmStatePayload | null) {
  if (!state) return "未学习";
  if (state.status === "mastered") return "已掌握";
  if (state.status === "due") return "待复习";
  if (state.mastery >= 85) return "待间隔复刷";
  if (state.mastery < 60) return "薄弱";
  return "训练中";
}

function masteryColor(mastery: number) {
  if (mastery >= 85) return "text-emerald-700 dark:text-emerald-400";
  if (mastery >= 60) return "text-amber-700 dark:text-amber-400";
  if (mastery > 0) return "text-orange-700 dark:text-orange-400";
  return "text-muted-foreground";
}

export function AlgorithmTraining({
  demoMode,
  plannerProblems,
  problem,
}: {
  demoMode: boolean;
  plannerProblems: readonly AlgorithmPlannerProblem[];
  problem: AlgorithmTrainingProblem;
}) {
  const [data, setData] = useState<AlgorithmDemoData | null>(null);
  const [timeZone, setTimeZone] = useState<string>(ALGORITHM_DEMO_TIME_ZONE);
  const [pausePeriods, setPausePeriods] = useState<PlanPausePeriod[]>([]);
  const [mode, setMode] = useState<TrainingMode>("idle");
  const [clock, setClock] = useState(() => Date.now());
  const [feedbackEndedAt, setFeedbackEndedAt] = useState<number | null>(null);
  const [completion, setCompletion] =
    useState<CompleteAlgorithmAttemptResult | null>(null);
  const [result, setResult] = useState<AlgorithmResult | "">("");
  const [independence, setIndependence] =
    useState<AlgorithmIndependence | "">("");
  const [waCount, setWaCount] = useState("0");
  const [mistakeTags, setMistakeTags] = useState<AlgorithmMistakeTag[]>([]);
  const [code, setCode] = useState("");
  const [aiStatus, setAiStatus] = useState<"idle" | "loading">("idle");
  const [aiError, setAiError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const codeRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingCodeCaretRef = useRef<number | null>(null);
  /** 先按 Esc 再按 Tab 时放行，保留"用键盘离开编辑器"的能力。 */
  const escapeCodeEditorRef = useRef(false);

  // 手动改写代码后把光标放回预期位置；只在确实排过队时动作。
  useEffect(() => {
    const caret = pendingCodeCaretRef.current;
    if (caret === null) return;
    pendingCodeCaretRef.current = null;
    codeRef.current?.setSelectionRange(caret, caret);
  }, [code]);

  const applyCode = useCallback((nextCode: string, attemptId: string) => {
    setCode(nextCode);
    setAiError(null);
    if (!saveCodeDraft(attemptId, nextCode)) {
      setError("代码已保留在当前页面，但无法自动保存草稿。");
    }
  }, []);

  /**
   * Tab 在编辑区内缩进，Shift+Tab 反缩进，不再把焦点移出输入框。
   * 需要离开编辑器时先按 Esc 再按 Tab。
   */
  function handleCodeKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") {
      escapeCodeEditorRef.current = true;
      return;
    }
    if (event.key !== "Tab") return;
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (escapeCodeEditorRef.current) {
      escapeCodeEditorRef.current = false;
      return;
    }
    if (!activeAttempt) return;

    const target = event.currentTarget;
    event.preventDefault();
    const result = computeTabIndent({
      value: code,
      selectionStart: target.selectionStart,
      selectionEnd: target.selectionEnd,
      outdent: event.shiftKey,
    });
    if (result.value === code) return;

    // 光标处的纯插入交给 setRangeText：它直接改 DOM 值，React 不会覆盖光标。
    if (result.replacement !== null && target.selectionStart === target.selectionEnd) {
      target.setRangeText(result.replacement, target.selectionStart, target.selectionEnd, "end");
      applyCode(target.value, activeAttempt.id);
      return;
    }
    pendingCodeCaretRef.current = result.selectionEnd;
    applyCode(result.value, activeAttempt.id);
  }
  const applyCloudSnapshot = useCallback((snapshot: CloudTrainingSnapshot) => {
    setData(snapshot.algorithm);
    setTimeZone(snapshot.profile.timeZone);
    setPausePeriods(snapshot.profile.pausePeriods ?? []);
    setMode((current) =>
      current === "feedback" || current === "complete"
        ? current
        : snapshot.algorithm.activeAttempts[problem.id]
          ? "timing"
          : "idle",
    );
  }, [problem.id]);
  const cloud = useCloudTrainingSnapshot(!demoMode, applyCloudSnapshot);

  const activeAttempt = data?.activeAttempts[problem.id] ?? null;
  const currentState = data?.states[problem.id] ?? null;
  const elapsedSeconds = activeAttempt
    ? Math.max(0, Math.floor((clock - new Date(activeAttempt.startedAt).getTime()) / 1000))
    : 0;
  const feedbackDuration = activeAttempt
    ? Math.max(
        0,
        Math.floor(
          ((feedbackEndedAt ?? clock) - new Date(activeAttempt.startedAt).getTime()) / 1000,
        ),
      )
    : 0;

  const currentTask = useMemo(
    () =>
      data
        ? Object.values(data.dailyTasks)
            .flat()
            .find((task) => task.problemId === problem.id && task.date === Object.keys(data.dailyTasks).sort().at(-1))
        : undefined,
    [data, problem.id],
  );

  useEffect(() => {
    if (!demoMode) return;
    return subscribeDemoTraining(["algorithm"], () => {
      try {
        const loaded = loadDemoAlgorithmTraining(window.localStorage, plannerProblems);
        if (!loaded.saved) setError("无法保存本地训练数据，请检查浏览器存储空间。");
        setData(loaded.data);
        setTimeZone(loaded.profile.timeZone);
        setPausePeriods(loaded.profile.pausePeriods ?? []);
        setMode((current) => loaded.data.activeAttempts[problem.id]
          ? "timing"
          : current === "timing" ? "idle" : current);
      } catch (loadError) {
        setError(errorMessage(loadError));
      }
    });
  }, [demoMode, plannerProblems, problem.id]);

  useEffect(() => {
    if (mode !== "timing" || !activeAttempt) return;

    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [activeAttempt, mode]);

  useEffect(() => {
    const activeAttemptId = activeAttempt?.id;
    if (!activeAttemptId) return;

    const timers: number[] = [];
    try {
      const draft = window.localStorage.getItem(codeDraftKey(activeAttemptId));
      const initialCode = draft ?? problem.javaStarterCode;
      timers.push(window.setTimeout(() => setCode(initialCode), 0));
      if (draft === null && problem.javaStarterCode && !saveCodeDraft(activeAttemptId, problem.javaStarterCode)) {
        timers.push(window.setTimeout(
          () => setError("初始代码已载入，但无法自动保存草稿。"),
          0,
        ));
      }
    } catch {
      timers.push(window.setTimeout(
        () => setError("无法读取代码草稿；本次页面内输入仍可正常提交。"),
        0,
      ));
    }
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [activeAttempt?.id, problem.javaStarterCode]);

  function persist(nextData: AlgorithmDemoData) {
    if (!saveAlgorithmDemoData(window.localStorage, nextData)) {
      setError("无法保存本地训练数据，请检查浏览器存储空间。");
      return false;
    }

    setData(nextData);
    window.dispatchEvent(new Event(ALGORITHM_DEMO_CHANGED_EVENT));
    return true;
  }

  async function handleStart() {
    if (!data || saving) return;

    setError(null);
    setSaving(true);
    try {
      if (!demoMode) {
        const started = await startCloudAttempt(problem.id);
        cloud.applyMutation(started.mutation);
        setMode("timing");
        setClock(Date.now());
        return;
      }
      const started = startDemoAlgorithmAttempt({
        data,
        problemId: problem.id,
        startedAt: new Date(),
        timeZone,
      });
      if (persist(started.data)) {
        setMode("timing");
        setClock(Date.now());
      }
    } catch (startError) {
      setError(errorMessage(startError));
    } finally {
      setSaving(false);
    }
  }

  function handleFinish() {
    if (!activeAttempt) return;

    setError(null);
    setFeedbackEndedAt(Date.now());
    setMode("feedback");
  }

  async function handleCancel() {
    if (!data || !activeAttempt || saving) return;
    if (!window.confirm("取消本次训练？本次计时和未提交代码将被清除，历史成绩与 Mastery 不受影响。")) {
      return;
    }

    setError(null);
    setSaving(true);
    try {
      if (!demoMode) {
        const canceled = await cancelCloudAttempt({
          attemptId: activeAttempt.id,
          problemId: problem.id,
        });
        cloud.applyMutation(canceled.mutation);
      } else {
        const canceled = cancelDemoAlgorithmAttempt({
          data,
          attemptId: activeAttempt.id,
          problemId: problem.id,
        });
        if (!persist(canceled.data)) return;
      }
      clearCodeDraft(activeAttempt.id);
      setCode("");
      setFeedbackEndedAt(null);
      setMode("idle");
    } catch (cancelError) {
      setError(errorMessage(cancelError));
    } finally {
      setSaving(false);
    }
  }

  function toggleMistakeTag(tag: AlgorithmMistakeTag) {
    setMistakeTags((current) =>
      current.includes(tag)
        ? current.filter((value) => value !== tag)
        : [...current, tag],
    );
  }

  function handleRestoreStarterCode() {
    if (!activeAttempt) return;

    if (code.length > 0 && code !== problem.javaStarterCode && !window.confirm("恢复初始代码会替换当前编辑内容，确定继续吗？")) {
      return;
    }

    setCode(problem.javaStarterCode);
    setAiError(null);
    if (!saveCodeDraft(activeAttempt.id, problem.javaStarterCode)) {
      setError("初始代码已恢复，但无法自动保存草稿。");
      return;
    }
    setError(null);
  }

  async function handleAiAnalysis() {
    const completed = completion;
    const savedCode = completed?.attempt.code?.trim();
    if (!completed || !savedCode || !data || aiStatus === "loading") return;

    setAiError(null);
    setAiStatus("loading");
    try {
      const payload = await fetchJson("/api/ai/analyze-code", {
        method: "POST",
        headers: await aiRequestHeaders(),
        body: JSON.stringify({ problemId: problem.id, code: savedCode }),
      }, "AI 分析失败，请稍后重试。");
      const value = payload && typeof payload === "object" && "analysis" in payload
        ? payload.analysis
        : null;
      const analysis = parseAlgorithmCodeAnalysis(value);
      if (!demoMode) {
        const saved = await saveCloudAlgorithmAnalysis({
          attemptId: completed.attempt.id,
          problemId: problem.id,
          aiAnalysis: analysis,
        });
        cloud.applyMutation(saved.mutation);
        setCompletion((current) => current?.attempt.id === saved.mutation.attempt.id
          ? { ...current, attempt: saved.mutation.attempt }
          : current);
        return;
      }

      const saved = attachDemoAlgorithmAnalysis({
        data,
        attemptId: completed.attempt.id,
        problemId: problem.id,
        aiAnalysis: analysis,
      });
      if (!persist(saved.data)) {
        throw new Error("AI 复盘已生成，但未能保存，请重试。");
      }
      setCompletion((current) => current?.attempt.id === saved.attempt.id
        ? { ...current, attempt: saved.attempt }
        : current);
    } catch (analysisError) {
      setAiError(errorMessage(analysisError));
    } finally {
      setAiStatus("idle");
    }
  }

  async function handleSubmitFeedback(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data || !activeAttempt || saving) return;
    // 不给默认值：默认最好成绩会让随手保存把没掌握的题记成已掌握
    if (!result || !independence) {
      setError("请先选择结果和独立性。");
      return;
    }

    const parsedWaCount = Number(waCount);
    const submittedCode = code.trim() && code !== problem.javaStarterCode ? code : null;
    if (!Number.isSafeInteger(parsedWaCount) || parsedWaCount < 0 || parsedWaCount > 3) {
      setError("WA 次数必须是 0、1、2 或 3+。");
      return;
    }

    setError(null);
    setSaving(true);
    try {
      if (!demoMode) {
        const completed = await completeCloudAttempt({
          attemptId: activeAttempt.id,
          problemId: problem.id,
          finishedAt: new Date(feedbackEndedAt ?? Date.now()).toISOString(),
          result,
          independence,
          waCount: parsedWaCount,
          mistakeTags,
          code: submittedCode,
          aiAnalysis: null,
        });
        cloud.applyMutation(completed.mutation);
        setCompletion(completed.mutation.completion);
        setClock(Date.now());
        setMode("complete");
        setFeedbackEndedAt(null);
        clearCodeDraft(activeAttempt.id);
        return;
      }
      const completed = completeDemoAlgorithmAttempt({
        data,
        problemId: problem.id,
        difficulty: problem.difficulty,
        finishedAt: new Date(feedbackEndedAt ?? Date.now()),
        result,
        independence,
        waCount: parsedWaCount,
        mistakeTags,
        code: submittedCode,
        aiAnalysis: null,
        timeZone,
      });
      if (persist(completed.data)) {
        setCompletion(completed);
        setClock(Date.now());
        setMode("complete");
        setFeedbackEndedAt(null);
        clearCodeDraft(activeAttempt.id);
      }
    } catch (completionError) {
      setError(errorMessage(completionError));
    } finally {
      setSaving(false);
    }
  }

  function handleTrainAgain() {
    setCompletion(null);
    setResult("");
    setIndependence("");
    setWaCount("0");
    setMistakeTags([]);
    setCode("");
    setAiStatus("idle");
    setAiError(null);
    setError(null);
    setMode("idle");
  }

  const pauseStartedAt = isPlanPaused(pausePeriods)
    ? Date.parse(getTrainingDayStart(pausePeriods.at(-1)!.start, timeZone))
    : null;
  const nextTask = completion && data ? selectNextTrainingTask({
    currentId: problem.id,
    planStartDate: data.planStartDate,
    todayKey: getAlgorithmTrainingDateKey(new Date(clock), timeZone),
    now: clock,
    pauseStartedAt,
    tasks: Object.values(data.dailyTasks).flat().map((task) => ({
      id: task.problemId,
      date: task.date,
      status: task.status,
      sortOrder: task.sortOrder,
      taskType: task.taskType,
    })),
    states: Object.values(data.states).map((item) => ({
      id: item.problemId,
      attemptCount: item.attemptCount,
      nextReviewAt: item.nextReviewAt,
    })),
    catalog: plannerProblems.map((item) => ({
      id: item.id,
      order: item.orderIndex,
    })),
  }) : null;
  const mastery = currentState?.mastery ?? 0;
  const pageStatus = data === null
      ? "正在加载本地数据"
      : mode === "timing"
        ? "计时中"
        : mode === "feedback"
          ? "填写反馈"
          : mode === "complete"
            ? "本次已完成"
            : "准备开始";
  const codeEditor = activeAttempt ? (
    <div className="grid gap-2 text-sm font-medium">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <label htmlFor="java-code">Java 代码（可选）</label>
        <Button
          className="h-auto px-2 py-1 text-xs"
          onClick={handleRestoreStarterCode}
          type="button"
          variant="ghost"
        >
          恢复初始代码
        </Button>
      </div>
      <textarea
        autoCapitalize="off"
        autoCorrect="off"
        className="min-h-80 resize-y rounded-2xl border border-transparent bg-code px-5 py-4 font-mono text-sm font-normal leading-7 text-code-foreground caret-code-caret outline-none placeholder:text-code-muted focus-visible:ring-3 focus-visible:ring-ring/50 lg:min-h-[30rem]"
        id="java-code"
        maxLength={20_000}
        onChange={(event) => applyCode(event.target.value, activeAttempt.id)}
        onKeyDown={handleCodeKeyDown}
        placeholder="在这里编写或粘贴 Java 解题代码…"
        ref={codeRef}
        spellCheck={false}
        value={code}
      />
      <span className="text-xs font-normal text-muted-foreground">
        Tab 缩进、Shift+Tab 反缩进；需要移出编辑器时先按 Esc 再按 Tab。草稿自动保存，未修改的模板不会作为代码提交。
      </span>
    </div>
  ) : null;
  const starterPreview = (
    <div className="mt-6 rounded-2xl border bg-secondary/60 p-4">
      <p className="text-sm font-medium">Java 初始代码</p>
      <pre className="mt-3 max-h-80 overflow-auto rounded-xl bg-code p-5 font-mono text-sm leading-7 text-code-foreground">
        <code>{problem.javaStarterCode}</code>
      </pre>
      <p className="mt-3 text-xs text-muted-foreground">
        开始训练后可直接编辑，草稿会自动保存。
      </p>
    </div>
  );

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col px-5 py-8 sm:px-8 sm:py-16">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
            href="/algorithm"
          >
            ← 返回 Hot 100
          </Link>
          <p className="eyebrow mt-3">
            Algorithm training
          </p>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-medium ${demoMode ? "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200" : "text-muted-foreground"}`}
        >
          {demoMode ? "浏览器演示模式" : "持久数据库"}
        </span>
      </header>

      <section className="mt-10">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="rounded-full border px-2.5 py-1">Hot 100 · #{problem.leetcodeId}</span>
            <span
              className={`rounded-full px-2.5 py-1 font-medium ${
                problem.difficulty === "easy"
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                  : problem.difficulty === "medium"
                    ? "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
                    : "bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
              }`}
            >
              {problem.difficulty === "easy" ? "简单" : problem.difficulty === "medium" ? "中等" : "困难"}
            </span>
            {problem.tags.slice(0, 4).map((tag) => (
              <span className="rounded-full bg-muted px-2.5 py-1" key={tag}>
                {tag}
              </span>
            ))}
          </div>

          <h1 className="mt-5 text-3xl leading-tight sm:text-5xl">
            {problem.title}
          </h1>
          <p className="mt-2 font-serif text-lg text-muted-foreground italic">{problem.titleEn}</p>

          <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-3 rounded-2xl border bg-card px-5 py-4 text-sm text-muted-foreground shadow-sm [&_strong]:ml-1 [&_strong]:font-medium [&_strong]:text-foreground">
            <span>
              Mastery <strong className={masteryColor(mastery)}>{mastery}/100</strong>
            </span>
            <span>
              状态 <strong>{trainingStateLabel(currentState)}</strong>
            </span>
            <span>
              累计 <strong>{currentState?.attemptCount ?? 0} 次</strong>
            </span>
            <span>
              下次复习 <strong>{formatDate(currentState?.nextReviewAt ?? null, timeZone)}</strong>
            </span>
            <a
              className="ml-auto font-medium underline-offset-4 hover:underline"
              href={problem.url}
              rel="noreferrer"
              target="_blank"
            >
              在 LeetCode 打开 ↗
            </a>
          </div>

          <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start">
          <details
            aria-labelledby="problem-statement-heading"
            className="order-2 overflow-hidden rounded-3xl border bg-secondary/60 lg:order-1 lg:h-[calc(100vh-19rem)] lg:min-h-[36rem] lg:overflow-y-auto"
            open
          >
            <summary className="cursor-pointer px-5 py-4 text-sm font-semibold lg:hidden">
              题目说明
              <span className="ml-2 font-normal text-muted-foreground">点击收起/展开</span>
            </summary>
            <div className="hidden items-center justify-between gap-3 px-5 pt-5 lg:flex lg:px-6 lg:pt-6">
              <h2 className="text-xl font-medium" id="problem-statement-heading">
                题目说明
              </h2>
              <span className="rounded-full bg-background px-2.5 py-1 text-xs text-muted-foreground">
                静态快照
              </span>
            </div>
            <p className="whitespace-pre-wrap break-words border-t px-5 py-5 text-[0.95rem] leading-8 text-foreground/80 lg:mt-4 lg:border-0 lg:px-6 lg:pt-0">
              {problem.statement}
            </p>
          </details>

          <div className="order-1 min-w-0 rounded-3xl border bg-card p-5 shadow-sm sm:p-8 lg:order-2 lg:h-[calc(100vh-19rem)] lg:min-h-[36rem] lg:overflow-y-auto">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="eyebrow">当前刷次</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {currentTask?.status === "completed"
                    ? "今日任务已完成，可以继续巩固。"
                    : "先在 LeetCode 完成题目，再回来记录一次真实反馈。"}
                </p>
              </div>
              <span
                aria-live="polite"
                className={`rounded-full border px-3 py-1 text-xs font-medium ${mode === "timing" ? "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300" : "text-muted-foreground"}`}
              >
                {pageStatus}
              </span>
            </div>

            {mode === "timing" && activeAttempt ? (
              <div className="mt-8 space-y-5">
                <div className="rounded-2xl bg-primary px-6 py-7 text-primary-foreground shadow-sm sm:flex sm:items-center sm:justify-between sm:gap-6">
                  <div>
                    <p className="text-sm text-primary-foreground/90">本次已用时</p>
                    <p aria-live="polite" className="mt-1 font-mono text-4xl font-semibold tabular-nums">
                      {formatDuration(elapsedSeconds)}
                    </p>
                    <p className="mt-2 text-xs text-primary-foreground/90">
                      开始于 {formatDate(activeAttempt.startedAt, timeZone)} · 刷新页面会继续计时
                    </p>
                  </div>
                  <div className="mt-5 flex w-full flex-col-reverse gap-2 sm:mt-0 sm:w-auto sm:flex-row">
                    <Button
                      className="text-primary-foreground/90 hover:bg-white/10 hover:text-primary-foreground"
                      disabled={saving}
                      onClick={handleCancel}
                      type="button"
                      variant="ghost"
                    >
                      {saving ? "取消中…" : "取消训练"}
                    </Button>
                    <Button disabled={saving} onClick={handleFinish} type="button" variant="secondary">
                      结束训练，填写反馈
                    </Button>
                  </div>
                </div>
                <div className="rounded-xl border bg-muted/20 p-4 sm:p-5">
                  {codeEditor}
                </div>
              </div>
            ) : mode === "feedback" && activeAttempt ? (
              <AlgorithmFeedbackForm
                codeEditor={codeEditor}
                durationSeconds={feedbackDuration}
                independence={independence}
                mistakeTags={mistakeTags}
                onIndependenceChange={setIndependence}
                onResultChange={setResult}
                onSubmit={handleSubmitFeedback}
                onToggleMistakeTag={toggleMistakeTag}
                onWaCountChange={setWaCount}
                result={result}
                saving={saving}
                waCount={waCount}
              />
            ) : mode === "complete" && completion ? (
              <div aria-live="polite" className="mt-7 space-y-5">
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 dark:border-emerald-900 dark:bg-emerald-950/30">
                  <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">本次训练已保存</p>
                  <p className="mt-1 text-sm text-emerald-800/80 dark:text-emerald-300/80">分数和复习计划已经写入{demoMode ? "浏览器 Demo" : "数据库"}，下一次到期会重新进入任务。</p>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <Metric label="本次分数" value={`${completion.attempt.attemptScore ?? 0}`} />
                  <Metric label="Mastery" value={`${completion.state.mastery}`} />
                  <Metric label="下次复习" value={formatDate(completion.state.nextReviewAt, timeZone)} />
                </div>
                {completion.attempt.code ? (
                  <div className="rounded-2xl border bg-secondary/60 p-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-medium">AI 代码复盘（可选）</p>
                        <p className="mt-1 text-xs text-muted-foreground">训练已保存。AI 仅分析本次代码并记录复盘，不会修改 mastery。</p>
                      </div>
                      <Button disabled={aiStatus === "loading"} onClick={handleAiAnalysis} type="button" variant="outline">
                        {aiStatus === "loading"
                          ? "分析并保存中…"
                          : completion.attempt.aiAnalysis
                            ? "重新分析"
                            : "AI 分析代码"}
                      </Button>
                    </div>
                    {aiError ? <p aria-live="assertive" className="mt-3 text-sm text-destructive">{aiError}</p> : null}
                    {completion.attempt.aiAnalysis ? <CodeAnalysisPanel analysis={completion.attempt.aiAnalysis} /> : null}
                  </div>
                ) : null}
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                  {nextTask ? (
                    <Link
                      className="inline-flex h-10 items-center justify-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
                      href={`/algorithm/${nextTask.id}`}
                    >
                      {nextTrainingTaskLabel(nextTask)}
                    </Link>
                  ) : (
                    <span className="inline-flex h-9 items-center rounded-lg border border-dashed px-3 text-sm text-muted-foreground">
                      当前没有待完成的下一题
                    </span>
                  )}
                  <Button onClick={handleTrainAgain} type="button" variant="outline">再刷一次</Button>
                  <Link className="text-sm font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href="/algorithm">
                    返回题目列表
                  </Link>
                </div>
              </div>
            ) : (
              <div className="mt-8">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm text-muted-foreground">准备好后开始记录计时。</p>
                    <p className="mt-1 text-xs text-muted-foreground">计时只用于本次反馈，不会限制你的思考时间。</p>
                  </div>
                  <Button className="w-full sm:w-auto" disabled={!data || saving} onClick={handleStart} type="button">{saving ? "开始中…" : "开始训练"}</Button>
                </div>
                {starterPreview}
              </div>
            )}

            {error ?? cloud.error ? (
              <p aria-live="assertive" className="mt-4 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error ?? cloud.error}
              </p>
            ) : null}
          </div>
        </div>

      </section>
    </main>
  );
}
