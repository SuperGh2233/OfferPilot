"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";

import { ReviewRecallFeedback } from "@/components/review/review-recall-feedback";
import { UndoBar, useUndoWindow } from "@/components/training/undo-window";
import { Button } from "@/components/ui/button";
import { parseKnowledgeRecallAnalysis, type KnowledgeRecallAnalysis } from "@/lib/ai/knowledge-recall-analysis";
import { aiRequestHeaders } from "@/lib/ai/personal-key-client";
import {
  ALGORITHM_DEMO_TIME_ZONE,
  getAlgorithmTrainingDateKey,
  getTrainingDayStart,
} from "@/lib/algorithm/demo-store";
import { loadDemoKnowledgeTraining, subscribeDemoTraining } from "@/lib/demo/local-training";
import { fetchJson, HttpRequestError } from "@/lib/http/fetch-json";
import type { KnowledgeAttemptPayload, KnowledgeStatePayload } from "@/lib/knowledge/attempts";
import {
  KNOWLEDGE_DEMO_CHANGED_EVENT,
  learnDemoKnowledgeQuestion,
  recallDemoKnowledgeQuestion,
  saveKnowledgeDemoData,
  type KnowledgeDemoData,
} from "@/lib/knowledge/demo-store";
import { KNOWLEDGE_SELF_RATINGS, type KnowledgeReviewCard } from "@/lib/knowledge/review-card";
import { REVIEW_ANSWER_MAX_LENGTH, confirmGiveUp, readReviewDraft, saveReviewDraft } from "@/lib/knowledge/review-draft";
import { buildKnowledgeReviewQueue, nextKnowledgeReviewAt, type ReviewQueueItem } from "@/lib/knowledge/review-queue";
import type { KnowledgeSelfRating } from "@/lib/mastery/knowledge";
import type { KnowledgePlannerQuestion } from "@/lib/planner/knowledge";
import { isPlanPaused, type PlanPausePeriod } from "@/lib/profile/pause";
import type { CloudTrainingSnapshot } from "@/lib/supabase/training";
import { recordCloudKnowledge } from "@/lib/supabase/training-client";
import { useCloudTrainingSnapshot } from "@/lib/supabase/use-cloud-training";
import { isRecord } from "@/lib/validation";

const PREFETCH = 6;
const CARD_LOAD_ERROR = "题目暂时加载失败，请检查网络后重试。";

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
  draftScope,
  plannerQuestions,
}: {
  demoMode: boolean;
  draftScope: string;
  plannerQuestions: readonly KnowledgePlannerQuestion[];
}) {
  const [data, setData] = useState<KnowledgeDemoData | null>(null);
  const [timeZone, setTimeZone] = useState<string>(ALGORITHM_DEMO_TIME_ZONE);
  const [pausePeriods, setPausePeriods] = useState<PlanPausePeriod[]>([]);
  const [clock, setClock] = useState(() => Date.now());
  const [cards, setCards] = useState<Record<string, KnowledgeReviewCard>>({});
  const [missing, setMissing] = useState<ReadonlySet<string>>(() => new Set());
  const [activeItem, setActiveItem] = useState<ReviewQueueItem | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [recallOutcome, setRecallOutcome] = useState<RecallOutcome | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "checking" | "saving">("idle");
  const [error, setError] = useState<string | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);
  const [cardReload, setCardReload] = useState(0);
  const [doneCount, setDoneCount] = useState(0);
  const pendingAttempt = useRef<{ questionId: string; attemptId: string } | null>(null);
  const submitting = useRef(false);
  const openedAt = useRef<number | null>(null);
  const sessionHeading = useRef<HTMLHeadingElement>(null);
  const undo = useUndoWindow();

  useEffect(() => {
    openedAt.current ??= performance.now();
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

  // A background refresh cannot swap a card while it is being answered or reviewed.
  const current = recallOutcome?.item ?? activeItem ?? queue[0] ?? null;
  const card = current ? cards[current.questionId] : undefined;

  useEffect(() => {
    if (!card || openedAt.current === null) return;
    const start = openedAt.current;
    openedAt.current = null;
    try {
      performance.measure("offerpilot:review:first-card", { start, end: performance.now() });
    } catch {
      // Timing is optional on browsers without User Timing support.
    }
  }, [card]);

  const cardQuery = queue.slice(0, PREFETCH).map((item) => item.questionId).filter((id) => !cards[id]).join(",");
  useEffect(() => {
    if (!cardQuery) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12_000);
    let disposed = false;
    fetchJson(`/api/knowledge/cards?ids=${cardQuery}`, { signal: controller.signal }, CARD_LOAD_ERROR)
      .then((payload) => {
        if (disposed) return;
        if (!isRecord(payload) || !Array.isArray(payload.cards)) throw new Error(CARD_LOAD_ERROR);
        const loaded = payload.cards as KnowledgeReviewCard[];
        setCardError(null);
        setCards((existing) => ({ ...existing, ...Object.fromEntries(loaded.map((item) => [item.id, item])) }));
        const found = new Set(loaded.map((item) => item.id));
        const absent = cardQuery.split(",").filter((id) => !found.has(id));
        if (absent.length > 0) setMissing((existing) => new Set([...existing, ...absent]));
      })
      .catch((loadError: unknown) => {
        if (!disposed) setCardError(loadError instanceof HttpRequestError ? loadError.message : CARD_LOAD_ERROR);
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [cardQuery, cardReload]);

  function retryCards() {
    setCardError(null);
    setMissing(new Set());
    setCardReload((value) => value + 1);
  }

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
    if (!current || !card || submitting.current) return;
    submitting.current = true;
    setActiveItem(current);
    setError(null);
    setStatus("saving");
    try {
      const outcome = await record(current, card, { mode: "learn", selfRating });
      setFlash(`已记录，${formatDateTime(outcome.state.nextReviewAt, timeZone)} 复习`);
      setActiveItem(null);
      setRevealed(false);
      setDoneCount((count) => count + 1);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "保存学习结果失败。");
    } finally {
      submitting.current = false;
      setStatus("idle");
    }
  }

  async function recall(answerText: string) {
    if (!current || !card || submitting.current) return;
    submitting.current = true;
    setActiveItem(current);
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
      saveReviewDraft(draftScope, current.questionId, "");
      setDoneCount((count) => count + 1);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "保存回忆结果失败。");
    } finally {
      submitting.current = false;
      setStatus("idle");
    }
  }

  function next() {
    setRecallOutcome(null);
    setActiveItem(null);
    setRevealed(false);
    sessionHeading.current?.focus();
  }

  const remaining = queue.length;

  return (
    <main className="mx-auto flex min-h-[calc(100dvh-var(--app-header-height))] w-full max-w-xl flex-col px-4 pt-6 sm:pt-10 lg:max-w-6xl lg:px-8 lg:pt-14">
      <header>
        <p className="eyebrow mb-2">Daily review</p>
        <h1 className="scroll-mt-[calc(var(--app-header-height)+1rem)] text-3xl outline-none sm:text-4xl" ref={sessionHeading} tabIndex={-1}>八股复习</h1>
        <p className="mt-1 text-sm text-muted-foreground tabular-nums">
          {data ? `剩余 ${remaining} 张 · 本次已完成 ${doneCount} 张` : "正在读取复习卡片…"}
        </p>
        {paused ? <p className="mt-1 text-xs text-muted-foreground">计划已暂停，可补做暂停前的任务和到期复习。</p> : null}
      </header>

      {flash ? <p aria-live="polite" className="training-enter mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">{flash}</p> : null}
      {error ? <p role="alert" className="mt-4 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p> : null}
      {cloud.error ? <LoadIssue message={cloud.error} onRetry={() => void cloud.refresh()} disabled={status !== "idle"} /> : null}
      {cardError || missing.size > 0 ? (
        <LoadIssue message={cardError ?? `有 ${missing.size} 道题暂时未能加载。`} onRetry={retryCards} disabled={status !== "idle"} />
      ) : null}

      <div className="lg:mt-8 lg:grid lg:grid-cols-[minmax(0,1fr)_17rem] lg:items-start lg:gap-10">
        <div className="flex min-w-0 flex-1 flex-col">
          {!data ? null : !current ? (
            <section className="training-enter mt-10 rounded-3xl border bg-card p-8 text-center shadow-sm">
              <p className="training-success-mark mx-auto grid size-12 place-items-center rounded-full bg-emerald-100 text-xl text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" aria-hidden="true">✓</p>
              <h2 className="mt-4 text-2xl font-medium">{missing.size ? "已完成当前可用的复习卡片" : "今天的八股复习完成了"}</h2>
              <p className="mt-2 text-sm text-muted-foreground">
                下一次到期：{formatDateTime(nextKnowledgeReviewAt(data, clock), timeZone)}
              </p>
              <div className="mt-6 flex flex-col gap-2">
                <Link className="training-primary inline-flex h-12 items-center justify-center rounded-full bg-primary text-sm font-medium shadow-sm text-primary-foreground motion-safe:transition-transform motion-safe:active:scale-[0.98]" href="/dashboard">回到今日面板</Link>
                <Link className="inline-flex h-12 items-center justify-center rounded-full border text-sm font-medium" href="/knowledge">浏览题库</Link>
              </div>
            </section>
          ) : !card ? (
            cardError ? null : <p className="mt-10 text-center text-sm text-muted-foreground">正在载入题目…</p>
          ) : recallOutcome ? (
            <>
              <ReviewRecallFeedback
                attempt={recallOutcome.attempt}
                question={recallOutcome.card.question}
                mastery={recallOutcome.state.mastery}
                nextReviewLabel={formatDateTime(recallOutcome.state.nextReviewAt, timeZone)}
                aiNote={recallOutcome.aiNote}
                referenceAnswer={recallOutcome.card.shortAnswer}
              />
              <ActionBar>
                <Button className="training-primary h-12 w-full rounded-full text-base motion-safe:active:scale-[0.98]" onClick={next} type="button">下一张</Button>
              </ActionBar>
            </>
          ) : current.mode === "learn" ? (
            <>
              <section className="mt-5 flex-1 space-y-4 pb-40 sm:mt-6 lg:pb-0">
                <CardHeading key={current.questionId} item={current} card={card} label="新题" />
                {revealed ? (
                  <div className="training-enter space-y-5 rounded-3xl border bg-card p-6 text-sm">
                    {card.shortAnswer ? <p className="whitespace-pre-wrap rounded-2xl border-l-4 border-brand bg-secondary p-4 font-serif text-lg leading-8">{card.shortAnswer}</p> : null}
                    {card.keyPoints.length > 0 ? (
                      <div>
                        <p className="eyebrow">要记住的关键点</p>
                        <ul className="mt-3 list-disc space-y-2 pl-5 text-[0.95rem] leading-7 text-foreground/80 marker:text-brand">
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
                {undo.label ? (
                  <UndoBar label={undo.label} onUndo={undo.cancel} onConfirm={undo.flush} />
                ) : revealed ? (
                  <div className="grid grid-cols-2 gap-2">
                    {KNOWLEDGE_SELF_RATINGS.map((rating) => (
                      <Button
                        className="h-12 rounded-full"
                        disabled={status !== "idle"}
                        key={rating.value}
                        onClick={() => {
                          setActiveItem(current);
                          undo.schedule(rating.label, () => void learn(rating.value));
                        }}
                        type="button"
                        variant={rating.value >= 3 ? "default" : "outline"}
                      >
                        {rating.label}
                      </Button>
                    ))}
                  </div>
                ) : (
                  <Button className="training-primary h-12 w-full rounded-full text-base motion-safe:active:scale-[0.98]" onClick={() => {
                    setActiveItem(current);
                    setRevealed(true);
                  }} type="button">看答案</Button>
                )}
              </ActionBar>
            </>
          ) : (
            <ReviewRecallForm
              key={current.questionId}
              item={current}
              card={card}
              draftScope={draftScope}
              status={status}
              onEdit={() => setActiveItem(current)}
              onRecall={(answer) => void recall(answer)}
            />
          )}
        </div>
        <aside aria-label="本次复习概览" className="hidden lg:sticky lg:top-[calc(var(--app-header-height)+2rem)] lg:block">
          <div className="rounded-3xl border bg-card p-6 shadow-sm">
            <p className="eyebrow">Session</p>
            <p className="mt-3 font-serif text-5xl font-medium tabular-nums">{data ? remaining : "–"}</p>
            <p className="mt-1 text-sm text-muted-foreground">张待复习</p>
            <progress aria-label="本次复习进度" className="training-progress mt-5 h-1.5 w-full" max={Math.max(1, doneCount + remaining)} value={doneCount} />
            <dl className="mt-5 space-y-3 border-t pt-4 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">本次已完成</dt><dd className="tabular-nums">{doneCount} 张</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-muted-foreground">本次总计</dt><dd className="tabular-nums">{doneCount + remaining} 张</dd></div>
            </dl>
          </div>
          <p className="mt-4 px-2 text-xs leading-6 text-muted-foreground">先在心里回忆再作答；想不起来也如实提交，系统会据此安排下一次复习。</p>
        </aside>
      </div>
    </main>
  );
}

function LoadIssue({ message, onRetry, disabled }: { message: string; onRetry: () => void; disabled: boolean }) {
  return (
    <div className="mt-4 flex items-center justify-between gap-3 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
      <p role="alert">{message}</p>
      <Button className="shrink-0" variant="outline" disabled={disabled} onClick={onRetry} type="button">重试</Button>
    </div>
  );
}

function ReviewRecallForm({ item, card, draftScope, status, onEdit, onRecall }: {
  item: ReviewQueueItem;
  card: KnowledgeReviewCard;
  draftScope: string;
  status: "idle" | "checking" | "saving";
  onEdit: () => void;
  onRecall: (answer: string) => void;
}) {
  const [answer, setAnswer] = useState(() => readReviewDraft(draftScope, item.questionId));
  const [draftSaved, setDraftSaved] = useState(true);
  const busy = status !== "idle";
  const undo = useUndoWindow();

  function giveUp() {
    // 写过内容时已经弹窗确认；空白时一碰就记录，所以给撤销窗口
    if (answer.trim()) {
      if (confirmGiveUp(answer, (message) => window.confirm(message))) onRecall("");
      return;
    }
    onEdit();
    undo.schedule("想不起来", () => onRecall(""));
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && answer.trim()) onRecall(answer.trim());
  }

  return (
    <form className="mt-5 flex flex-1 flex-col pb-32 sm:mt-6 lg:pb-0" onSubmit={submit}>
      <CardHeading item={item} card={card} label="回忆" />
      <label className="mt-4 text-sm text-muted-foreground" htmlFor="review-answer">
        用自己的话说出要点，可以用键盘上的语音听写输入
      </label>
      <textarea
        className="mt-2 min-h-48 flex-1 resize-none rounded-3xl border border-input bg-card p-5 text-base leading-8 outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        id="review-answer"
        maxLength={REVIEW_ANSWER_MAX_LENGTH}
        onFocus={onEdit}
        onChange={(event) => {
          const value = event.target.value;
          undo.cancel();
          setAnswer(value);
          setDraftSaved(saveReviewDraft(draftScope, item.questionId, value));
        }}
        placeholder="例如说出结论、原理和使用场景"
        readOnly={busy}
        value={answer}
      />
      {answer ? <p className="mt-2 text-xs text-muted-foreground" role="status">{draftSaved ? "草稿已保存在此设备" : "无法保存草稿，请在离开页面前提交。"}</p> : null}
      <ActionBar>
        {undo.label ? <UndoBar label={undo.label} onUndo={undo.cancel} onConfirm={undo.flush} /> : null}
        <div className={undo.label ? "hidden" : "grid grid-cols-[auto_1fr] gap-2"}>
          <Button className="h-12 rounded-full" disabled={busy} onClick={giveUp} type="button" variant="outline">想不起来</Button>
          <Button className="training-primary h-12 rounded-full text-base motion-safe:active:scale-[0.98]" disabled={!answer.trim() || busy} type="submit">
            {status === "checking" ? "AI 复核中…" : status === "saving" ? "保存中…" : "提交回忆"}
          </Button>
        </div>
      </ActionBar>
    </form>
  );
}

function CardHeading({ item, card, label }: { item: ReviewQueueItem; card: KnowledgeReviewCard; label: string }) {
  return (
    <div className="training-question training-enter rounded-3xl border bg-card p-5 sm:p-7">
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <span className="rounded-full bg-brand/12 px-2.5 py-0.5 font-medium text-primary">{label}</span>
        <span>{SOURCE_LABEL[item.source]}</span>
        <span>·</span>
        <span>{card.category} · {card.topic}</span>
      </p>
      <h2 className="mt-4 font-serif text-2xl leading-snug font-medium wrap-anywhere sm:text-3xl">{card.question}</h2>
    </div>
  );
}

function ActionBar({ children }: { children: ReactNode }) {
  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 lg:static lg:z-auto lg:mt-6 lg:border-0 lg:bg-transparent lg:p-0 lg:backdrop-blur-none pt-3 pr-[max(1rem,env(safe-area-inset-right))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] backdrop-blur sm:inset-x-auto sm:left-1/2 sm:w-full sm:max-w-xl sm:-translate-x-1/2 sm:rounded-t-3xl sm:border-x lg:left-auto lg:max-w-none lg:translate-x-0 lg:rounded-none lg:border-x-0">
      <div className="mx-auto w-full max-w-xl lg:max-w-none">{children}</div>
    </div>
  );
}
