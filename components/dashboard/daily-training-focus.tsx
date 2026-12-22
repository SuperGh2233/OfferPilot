import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { getDailyTrainingFocus } from "@/lib/progress/daily-focus";

export function DailyTrainingFocus({ focus, paused = false, error, onRetry }: {
  focus: ReturnType<typeof getDailyTrainingFocus> | null;
  paused?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  const next = focus?.next;
  const title = !focus ? (error ? "暂时无法读取今日计划" : "正在读取今日计划…")
    : paused ? "计划已暂停"
    : focus.dayComplete ? "今日计划已完成"
    : focus.remaining > 0 ? `今天还剩 ${focus.remaining} 项`
    : "今天暂无计划任务";
  const taskKind = next?.kind === "algorithm" ? "算法" : "八股";
  const nextLabel = next?.inProgress ? `继续${taskKind}训练`
    : next?.source === "backlog" ? `补做${taskKind}训练`
    : next?.source === "due" ? `查看到期${taskKind}题`
    : `开始${taskKind}训练`;
  const progress = focus && !paused && focus.remaining > 0
    ? { done: focus.total - focus.remaining, total: focus.total }
    : null;

  return (
    <section aria-label="今日训练行动" className="training-hero training-enter rounded-3xl border bg-card p-6 sm:p-10 lg:flex lg:h-full lg:flex-col lg:justify-center">
      <p className="eyebrow mb-3">Today</p>
      <h2 className="text-3xl leading-tight sm:text-4xl" aria-live="polite">{title}</h2>
      {paused ? (
        <p className="mt-1 text-sm text-muted-foreground">暂停前的任务仍可继续。 <Link className="underline underline-offset-4" href="/settings">恢复计划</Link></p>
      ) : focus?.estimatedMinutes ? (
        <p className="mt-1 text-sm text-muted-foreground">剩余今日任务约 {focus.estimatedMinutes} 分钟</p>
      ) : focus?.dayComplete ? (
        <p className="mt-1 text-sm text-muted-foreground">已完成算法 {focus.algorithmCompleted} 项、八股 {focus.knowledgeCompleted} 项。</p>
      ) : null}

      {progress ? (
        <div className="mt-4 flex items-center gap-3">
          <progress aria-label="今日计划进度" className="training-progress h-1.5 min-w-0 flex-1" max={progress.total} value={progress.done} />
          <span aria-hidden="true" className="shrink-0 text-xs text-muted-foreground tabular-nums">{progress.done} / {progress.total}</span>
        </div>
      ) : null}

      <div className="mt-8 flex flex-col gap-2 min-[360px]:flex-row sm:gap-3">
        <Link className="training-primary group inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-primary px-3 text-center text-sm font-semibold shadow-sm text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-safe:transition-transform motion-safe:active:scale-[0.98] sm:flex-none sm:px-5" href="/review">
          开始八股复习
          <span aria-hidden="true" className="motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5">→</span>
        </Link>
        {next ? (
          <Link className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full border bg-card/75 px-3 text-center text-sm font-medium transition-colors hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:flex-none sm:px-5" href={next.href}>
            {nextLabel}
          </Link>
        ) : null}
      </div>

      {error ? (
        <div className="mt-3 flex items-start justify-between gap-3 border-t pt-3">
          <p className="min-w-0 break-words text-sm text-destructive" role="alert">{error}</p>
          <Button className="shrink-0" onClick={onRetry} size="sm" type="button" variant="outline">重试</Button>
        </div>
      ) : null}
    </section>
  );
}
