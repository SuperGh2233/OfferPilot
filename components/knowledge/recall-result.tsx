import type { KnowledgeAttemptPayload } from "../../lib/knowledge/attempts";

export function RecallResult({ attempt, variant = "detail" }: {
  attempt: KnowledgeAttemptPayload;
  variant?: "detail" | "review";
}) {
  const hasAnswer = Boolean(attempt.answerText?.trim());
  const review = variant === "review";
  const Heading = review ? "h3" : "h2";

  return (
    <div className="space-y-3">
      <div className="rounded-3xl border bg-muted/30 p-5">
        <Heading className="font-semibold">我的回答</Heading>
        <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7 text-foreground/80">
          {hasAnswer ? attempt.answerText : "本次选择：想不起来"}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-3xl border border-emerald-200 bg-card p-5 dark:border-emerald-900">
          <Heading className="font-semibold text-emerald-800 dark:text-emerald-400">{review ? "规则已匹配" : "你记住了"} · {attempt.matchedPoints.length}</Heading>
          {attempt.matchedPoints.length > 0 ? (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-emerald-800 dark:text-emerald-300">查看已覆盖关键点</summary>
              <ul className="mt-2 space-y-2 leading-6">
                {attempt.matchedPoints.map((point) => <li key={point.index}>✓ {point.point}</li>)}
              </ul>
            </details>
          ) : <p className="mt-3 text-sm text-muted-foreground">暂无匹配关键点</p>}
        </div>
        <div className="rounded-3xl border border-amber-200 bg-card p-5 dark:border-amber-900">
          <Heading className="font-semibold text-amber-800 dark:text-amber-400">{review ? "规则未匹配" : "还遗漏"} · {attempt.missingPoints.length}</Heading>
          <ul className="mt-3 space-y-2 text-sm leading-6">
            {attempt.missingPoints.map((point) => <li key={point.index}>△ {point.point}</li>)}
            {attempt.missingPoints.length === 0 ? <li className="text-muted-foreground">关键点全部覆盖</li> : null}
          </ul>
        </div>
        {!review ? <p className="sm:col-span-2 text-sm text-muted-foreground">
          确定性加权覆盖率：{attempt.coverageScore ?? 0}%
          {typeof attempt.effectiveCoverageScore === "number"
            && attempt.effectiveCoverageScore !== (attempt.coverageScore ?? 0)
            ? `（本次计分采用 ${attempt.effectiveCoverageScore}%）`
            : ""}
        </p> : null}
      </div>
    </div>
  );
}
