"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";

import { RecallResult } from "@/components/knowledge/recall-result";
import { Button } from "@/components/ui/button";
import { parseKnowledgeRecallAnalysis, type KnowledgeRecallAnalysis } from "@/lib/ai/knowledge-recall-analysis";
import { aiRequestHeaders } from "@/lib/ai/personal-key-client";
import {
  ALGORITHM_DEMO_TIME_ZONE,
  getAlgorithmTrainingDateKey,
  getTrainingDayStart,
} from "@/lib/algorithm/demo-store";
import { loadDemoKnowledgeTraining, subscribeDemoTraining } from "@/lib/demo/local-training";
import { fetchJson } from "@/lib/http/fetch-json";
import type { KnowledgeAttemptPayload, KnowledgeStatePayload } from "@/lib/knowledge/attempts";
import {
  KNOWLEDGE_DEMO_CHANGED_EVENT,
  learnDemoKnowledgeQuestion,
  recallDemoKnowledgeQuestion,
  saveKnowledgeDemoData,
  type KnowledgeDemoData,
} from "@/lib/knowledge/demo-store";
import { KNOWLEDGE_SELF_RATINGS, type KnowledgeReviewCard } from "@/lib/knowledge/review-card";
import { buildKnowledgeReviewQueue, nextKnowledgeReviewAt, type ReviewQueueItem } from "@/lib/knowledge/review-queue";
import type { KnowledgeSelfRating } from "@/lib/mastery/knowledge";
import type { KnowledgePlannerQuestion } from "@/lib/planner/knowledge";
import { isPlanPaused, type PlanPausePeriod } from "@/lib/profile/pause";
import type { CloudTrainingSnapshot } from "@/lib/supabase/training";
import { recordCloudKnowledge } from "@/lib/supabase/training-client";
import { useCloudTrainingSnapshot } from "@/lib/supabase/use-cloud-training";
import { isRecord } from "@/lib/validation";

const PREFETCH = 6;

type Outcome = { attempt: KnowledgeAttemptPayload; state: KnowledgeStatePayload };
type RecallOutcome = Outcome & { item: ReviewQueueItem; card: KnowledgeReviewCard; aiNote: string | null };

function formatDateTime(value: string | null, timeZone: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone })
    .format(new Date(value));
}

const SOURCE_LABEL: Record<ReviewQueueItem["source"], string> = {
  today: "今日任务",
  backlog: "补欠账",
  due: "到期复习",
};

export function ReviewSession({
  demoMode,
  plannerQuestions,
}: {
  demoMode: boolean;
  plannerQuestions: readonly KnowledgePlannerQuestion[];
}) {
  const [data, setData] = useState<KnowledgeDemoData | null>(null);
  const [timeZone, setTimeZone] = useState<string>(ALGORITHM_DEMO_TIME_ZONE);
  const [pausePeriods, setPausePeriods] = useState<PlanPausePeriod[]>([]);
  const [clock, setClock] = useState(() => Date.now());
  const [cards, setCards] = useState<Record<string, KnowledgeReviewCard>>({});
  const [missing, setMissing] = useState<ReadonlySet<string>>(() => new Set());
  const [revealed, setRevealed] = useState(false);
  const [answer, setAnswer] = useState("");
  const [recallOutcome, setRecallOutcome] = useState<RecallOutcome | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "checking" | "saving">("idle");
  const [error, setError] = useState<string | null>(null);
  const [doneCount, setDoneCount] = useState(0);
  const pendingAttempt = useRef<{ questionId: string; attemptId: string } | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const applyCloudSnapshot = useCallback((snapshot: CloudTrainingSnapshot) => {
    setData(snapshot.knowledge);
    setTimeZone(snapshot.profile.timeZone);
    setPausePeriods(snapshot.profile.pausePeriods ?? []);
  }, []);
  const cloud = useCloudTrainingSnapshot(!demoMode, applyCloudSnapshot);

  useEffect(() => {
    if (!demoMode) return;
    return subscribeDemoTraining(["knowledge"], () => {
      try {
        const loaded = loadDemoKnowledgeTraining(window.localStorage, plannerQuestions);
        setData(loaded.data);
        setTimeZone(loaded.profile.timeZone);
        setPausePeriods(loaded.profile.pausePeriods ?? []);
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : "读取本地训练数据失败。");
      }
    });
  }, [demoMode, plannerQuestions]);

  const paused = isPlanPaused(pausePeriods);
  const pauseStartedAt = paused ? Date.parse(getTrainingDayStart(pausePeriods.at(-1)!.start, timeZone)) : null;
  const queue = useMemo(() => {
    if (!data) return [];
    const todayKey = getAlgorithmTrainingDateKey(new Date(clock), timeZone);
    return buildKnowledgeReviewQueue({ data, todayKey, now: clock, pauseStartedAt })
      .filter((item) => !missing.has(item.questionId));
  }, [clock, data, missing, pauseStartedAt, timeZone]);

  // The result screen pins its card so a background refresh cannot swap it out.
  const current = recallOutcome?.item ?? queue[0] ?? null;
  const card = current ? cards[current.questionId] : undefined;

  const wantedIds = useMemo(
    () => queue.slice(0, PREFETCH).map((item) => item.questionId).filter((id) => !cards[id]),
    [cards, queue],
  );
  useEffect(() => {
    if (wantedIds.length === 0) return;
    let cancelled = false;
    fetchJson(`/api/knowledge/cards?ids=${wantedIds.join(",")}`, undefined, "读取题目内容失败，请检查网络后重试。")
      .then((payload) => {
        if (cancelled) return;
        const loaded = isRecord(payload) && Array.isArray(payload.cards) ? (payload.cards as KnowledgeReviewCard[]) : [];
        setCards((existing) => ({ ...existing, ...Object.fromEntries(loaded.map((item) => [item.id, item])) }));
        const found = new Set(loaded.map((item) => item.id));
        const absent = wantedIds.filter((id) => !found.has(id));
        if (absent.length > 0) setMissing((existing) => new Set([...existing, ...absent]));
      })
      .catch((loadError: unknown) => {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : "读取题目内容失败。");
      });
    return () => {
      cancelled = true;
    };
  }, [wantedIds]);

  function attemptIdFor(questionId: string) {
    if (pendingAttempt.current?.questionId !== questionId) {
      pendingAttempt.current = { questionId, attemptId: crypto.randomUUID() };
    }
    return pendingAttempt.current.attemptId;
  }

  async function record(
    item: ReviewQueueItem,
    target: KnowledgeReviewCard,
    input: { mode: "learn"; selfRating: KnowledgeSelfRating } | { mode: "recall"; answerText: string; aiAnalysis: KnowledgeRecallAnalysis | null },
  ): Promise<Outcome> {
    if (!demoMode) {
      const identity = { attemptId: attemptIdFor(item.questionId), questionId: item.questionId, attemptedAt: new Date().toISOString() };
      const response = await recordCloudKnowledge(input.mode === "learn"
        ? { ...identity, mode: "learn", selfRating: input.selfRating }
        : { ...identity, mode: "recall", answerText: input.answerText, aiAnalysis: input.aiAnalysis });
      cloud.applyMutation(response.mutation);
      pendingAttempt.current = null;
      return response.mutation.result;
    }
    if (!data) throw new Error("训练数据尚未加载。");
    const result = input.mode === "learn"
      ? learnDemoKnowledgeQuestion({ data, questionId: item.questionId, selfRating: input.selfRating, timeZone })
      : recallDemoKnowledgeQuestion({
          data,
          questionId: item.questionId,
          answerText: input.answerText,
          keyPoints: target.keyPoints,
          keywordAliases: target.keywordAliases,
          keyPointWeights: target.keyPointWeights,
          aiAnalysis: input.aiAnalysis,
          timeZone,
        });
    if (!saveKnowledgeDemoData(window.localStorage, result.data)) {
      throw new Error("无法保存本地训练数据，请检查浏览器存储空间。");
    }
    setData(result.data);
    window.dispatchEvent(new Event(KNOWLEDGE_DEMO_CHANGED_EVENT));
    return { attempt: result.attempt, state: result.state };
  }

  async function learn(selfRating: KnowledgeSelfRating) {
    if (!current || !card || status !== "idle") return;
    setError(null);
    setStatus("saving");
    try {
      const outcome = await record(current, card, { mode: "learn", selfRating });
      setFlash(`已记录，${formatDateTime(outcome.state.nextReviewAt, timeZone)} 复习`);
      setRevealed(false);
      setDoneCount((count) => count + 1);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "保存学习结果失败。");
    } finally {
      setStatus("idle");
    }
  }

  async function recall(answerText: string) {
    if (!current || !card || status !== "idle") return;
    setError(null);
    setFlash(null);
    let aiAnalysis: KnowledgeRecallAnalysis | null = null;
    let aiNote: string | null = null;
    try {
      if (answerText) {
        setStatus("checking");
        try {
          const payload = await fetchJson("/api/ai/analyze-recall", {
            method: "POST",
            headers: await aiRequestHeaders(),
            body: JSON.stringify({ questionId: current.questionId, answerText }),
          }, "AI 复核暂时不可用。");
          aiAnalysis = parseKnowledgeRecallAnalysis(isRecord(payload) ? payload.analysis : null, card.keyPoints.length);
        } catch (aiError) {
          aiNote = `本次按关键点覆盖计分：${aiError instanceof Error ? aiError.message : "AI 复核暂时不可用。"}`;
        }
      }
      setStatus("saving");
      const outcome = await record(current, card, { mode: "recall", answerText, aiAnalysis });
      setRecallOutcome({ ...outcome, item: current, card, aiNote });
      setAnswer("");
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "保存回忆结果失败。");
    } finally {
      setStatus("idle");
    }
  }

  function next() {
    setRecallOutcome(null);
    setRevealed(false);
    setDoneCount((count) => count + 1);
  }

  function submitRecall(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void recall(answer.trim());
  }

  const remaining = queue.length;
  const loadError = error ?? cloud.error;

  return (
    <main className="mx-auto flex min-h-[calc(100dvh-4rem)] w-full max-w-xl flex-col px-4 pt-5">
      <header className="flex items-baseline justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">八股复习</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {data ? `剩余 ${remaining} 张 · 本次已完成 ${doneCount} 张` : "正在读取复习卡片…"}
            {paused ? " · 计划已暂停，仅显示暂停前到期的复习" : ""}
          </p>
        </div>
        <Link className="text-xs font-medium text-muted-foreground underline-offset-4 hover:underline" href="/dashboard">
          今日面板
        </Link>
      </header>

      {flash ? <p aria-live="polite" className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">{flash}</p> : null}
      {loadError ? <p aria-live="assertive" className="mt-4 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{loadError}</p> : null}

      {!data ? null : !current ? (
        <section className="mt-10 rounded-2xl border bg-card p-6 text-center shadow-sm">
          <p className="text-3xl" aria-hidden="true">✓</p>
          <h2 className="mt-3 text-lg font-semibold">今天的八股复习完成了</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            下一次到期：{formatDateTime(nextKnowledgeReviewAt(data, clock), timeZone)}
          </p>
          <div className="mt-6 flex flex-col gap-2">
            <Link className="inline-flex h-11 items-center justify-center rounded-lg bg-primary text-sm font-medium text-primary-foreground" href="/dashboard">回到今日面板</Link>
            <Link className="inline-flex h-11 items-center justify-center rounded-lg border text-sm font-medium" href="/knowledge">浏览题库</Link>
          </div>
        </section>
      ) : !card ? (
        <p className="mt-10 text-center text-sm text-muted-foreground">正在载入题目…</p>
      ) : recallOutcome ? (
        <>
          <section aria-live="polite" className="mt-5 flex-1 space-y-4 pb-28">
            <p className="text-xs text-muted-foreground">{recallOutcome.card.category} · {recallOutcome.card.topic}</p>
            <h2 className="text-lg font-semibold leading-7">{recallOutcome.card.question}</h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">Mastery</p>
                <p className="mt-1 text-lg font-semibold">{recallOutcome.state.mastery}</p>
              </div>
              <div className="rounded-xl border bg-muted/30 p-3">
                <p className="text-xs text-muted-foreground">下次复习</p>
                <p className="mt-1 text-sm font-semibold">{formatDateTime(recallOutcome.state.nextReviewAt, timeZone)}</p>
              </div>
            </div>
            {recallOutcome.aiNote ? <p className="text-xs text-muted-foreground">{recallOutcome.aiNote}</p> : null}
            <RecallResult attempt={recallOutcome.attempt} />
            {recallOutcome.card.shortAnswer ? (
              <details className="rounded-xl border p-4 text-sm">
                <summary className="cursor-pointer font-medium">参考答案</summary>
                <p className="mt-3 whitespace-pre-wrap leading-7 text-foreground/80">{recallOutcome.card.shortAnswer}</p>
              </details>
            ) : null}
          </section>
          <ActionBar>
            <Button className="h-12 w-full text-base" onClick={next} type="button">下一张</Button>
          </ActionBar>
        </>
      ) : current.mode === "learn" ? (
        <>
          <section className="mt-5 flex-1 space-y-4 pb-40">
            <CardHeading item={current} card={card} label="新题" />
            {revealed ? (
              <div className="space-y-4 rounded-2xl border bg-card p-5 text-sm">
                {card.shortAnswer ? <p className="whitespace-pre-wrap leading-7">{card.shortAnswer}</p> : null}
                {card.keyPoints.length > 0 ? (
                  <div>
                    <p className="font-medium">要记住的关键点</p>
                    <ul className="mt-2 list-disc space-y-1 pl-5 leading-6 text-foreground/80">
                      {card.keyPoints.map((point) => <li key={point}>{point}</li>)}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">先在心里想一想怎么回答，再看答案。</p>
            )}
          </section>
          <ActionBar>
            {revealed ? (
              <div className="grid grid-cols-2 gap-2">
                {KNOWLEDGE_SELF_RATINGS.map((rating) => (
                  <Button
                    className="h-12"
                    disabled={status !== "idle"}
                    key={rating.value}
                    onClick={() => void learn(rating.value)}
                    type="button"
                    variant={rating.value >= 3 ? "default" : "outline"}
                  >
                    {rating.label}
                  </Button>
                ))}
              </div>
            ) : (
              <Button className="h-12 w-full text-base" onClick={() => setRevealed(true)} type="button">看答案</Button>
            )}
          </ActionBar>
        </>
      ) : (
        <form className="mt-5 flex flex-1 flex-col pb-40" onSubmit={submitRecall}>
          <CardHeading item={current} card={card} label="回忆" />
          <label className="mt-4 text-xs text-muted-foreground" htmlFor="review-answer">
            用自己的话说出要点，可以用键盘上的语音听写输入
          </label>
          <textarea
            className="mt-2 min-h-48 flex-1 resize-none rounded-2xl border bg-background p-4 text-base leading-7 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
            id="review-answer"
            maxLength={5_000}
            onChange={(event) => setAnswer(event.target.value)}
            placeholder="例如：先说结论，再说原理和使用场景…"
            value={answer}
          />
          <ActionBar>
            <div className="grid grid-cols-[auto_1fr] gap-2">
              <Button className="h-12" disabled={status !== "idle"} onClick={() => void recall("")} type="button" variant="outline">想不起来</Button>
              <Button className="h-12 text-base" disabled={!answer.trim() || status !== "idle"} type="submit">
                {status === "checking" ? "AI 复核中…" : status === "saving" ? "保存中…" : "提交回忆"}
              </Button>
            </div>
          </ActionBar>
        </form>
      )}
    </main>
  );
}

function CardHeading({ item, card, label }: { item: ReviewQueueItem; card: KnowledgeReviewCard; label: string }) {
  return (
    <div>
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="rounded-full border px-2 py-0.5 font-medium text-foreground">{label}</span>
        <span>{SOURCE_LABEL[item.source]}</span>
        <span>·</span>
        <span>{card.category} · {card.topic}</span>
      </p>
      <h2 className="mt-3 text-lg font-semibold leading-7">{card.question}</h2>
    </div>
  );
}

function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
      <div className="mx-auto w-full max-w-xl">{children}</div>
    </div>
  );
}
