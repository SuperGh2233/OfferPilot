import { useEffect, useRef } from "react";

import { RecallResult } from "@/components/knowledge/recall-result";
import type { KnowledgeAttemptPayload } from "@/lib/knowledge/attempts";
import { knowledgeRecallHint, knowledgeRecallPointTexts } from "@/lib/knowledge/recall-history";

export function ReviewRecallFeedback({ attempt, question, mastery, nextReviewLabel, aiNote, referenceAnswer }: {
  attempt: KnowledgeAttemptPayload;
  question: string;
  mastery: number;
  nextReviewLabel: string;
  aiNote: string | null;
  referenceAnswer: string | null;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);

  const ruleScore = attempt.coverageScore ?? 0;
  const effectiveScore = attempt.effectiveCoverageScore ?? ruleScore;
  const ai = attempt.aiAnalysis;
  const usedAi = ai && effectiveScore === ai.semanticScore && effectiveScore > ruleScore;
  const pointTexts = knowledgeRecallPointTexts(attempt);
  const coveredPoints = ai?.coveredPoints.filter((point) => pointTexts.has(point.index)) ?? [];

  return (
    <section aria-labelledby="review-result-heading" className="training-enter mt-6 flex-1 space-y-3 pb-28">
      <div className="flex items-center gap-3 rounded-2xl border border-emerald-200/80 bg-emerald-50/75 px-4 py-3 dark:border-emerald-900/80 dark:bg-emerald-950/35">
        <span aria-hidden="true" className="training-success-mark grid size-10 shrink-0 place-items-center rounded-full bg-emerald-100 text-lg text-emerald-800 dark:bg-emerald-900 dark:text-emerald-300">✓</span>
        <div>
          <h2 className="scroll-mt-[calc(var(--app-header-height)+1rem)] text-lg font-semibold tracking-tight text-emerald-800 outline-none dark:text-emerald-300" id="review-result-heading" ref={heading} tabIndex={-1}>复习已记录</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">下次复习 · {nextReviewLabel}</p>
        </div>
      </div>
      <div className="rounded-2xl border bg-card p-4 sm:p-5">
        <h3 className="text-sm font-semibold text-primary">下次复习建议</h3>
        <p className="mt-2 text-base leading-7 wrap-anywhere">{knowledgeRecallHint(attempt)}</p>
      </div>
      <details className="training-disclosure rounded-xl border bg-card text-sm leading-6">
        <summary className="min-h-11 cursor-pointer rounded-xl px-4 py-2.5 font-medium focus-visible:ring-2 focus-visible:ring-ring">计分与作答详情</summary>
        <div className="space-y-4 border-t p-4 wrap-anywhere">
          <div>
            <p className="font-medium">{question}</p>
            <p className="mt-2 font-semibold">本次计分覆盖率 {effectiveScore}% · 掌握度 {mastery}</p>
            <p className="text-muted-foreground">
              {usedAi ? "采用 AI 语义复核" : "采用关键点规则匹配"}。规则匹配 {ruleScore}%
              {ai ? `，AI 复核 ${ai.semanticScore}%` : ""}。
            </p>
            {aiNote ? <p className="text-muted-foreground">{aiNote}</p> : null}
          </div>
          {coveredPoints.length > 0 ? (
            <div>
              <h3 className="font-medium">AI 认可的表达</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
                {coveredPoints.map((point) => (
                  <li key={point.index}>{pointTexts.get(point.index)} · {point.evidence}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <RecallResult attempt={attempt} variant="review" />
        </div>
      </details>
      {referenceAnswer ? (
        <details className="training-disclosure rounded-xl border bg-card text-sm leading-6">
          <summary className="min-h-11 cursor-pointer rounded-xl px-4 py-2.5 font-medium focus-visible:ring-2 focus-visible:ring-ring">参考答案</summary>
          <p className="border-t p-4 leading-7 wrap-anywhere whitespace-pre-wrap text-foreground/80">{referenceAnswer}</p>
        </details>
      ) : null}
    </section>
  );
}
