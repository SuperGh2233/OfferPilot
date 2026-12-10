import { AnswerContent } from "@/components/knowledge/answer-content";
import type { KnowledgeTrainingQuestion } from "@/components/knowledge/knowledge-training";
import { RecallScoreComparison } from "@/components/knowledge/recall-score-comparison";
import { UnderstandingCoach } from "@/components/knowledge/understanding-coach";
import type { KnowledgeRecallAnalysis } from "@/lib/ai/knowledge-recall-analysis";

export function AnswerPanel({ question, collapsed = false, showUnderstandingCoach = false }: {
  question: KnowledgeTrainingQuestion;
  collapsed?: boolean;
  showUnderstandingCoach?: boolean;
}) {
  const content = (
    <div className="space-y-6">
      <div className="rounded-2xl border-l-4 border-brand bg-secondary p-5">
        <p className="eyebrow">一句话答案</p>
        <p className="mt-2 font-serif text-lg leading-8">{question.shortAnswer || "暂无简答"}</p>
      </div>
      <div>
        <h2 className="text-lg font-medium">面试回答</h2>
        <div className="mt-2"><AnswerContent text={question.interviewAnswer || "暂无面试答案"} /></div>
      </div>
      <details className="rounded-2xl border bg-card p-5">
        <summary className="cursor-pointer text-sm font-medium">展开完整答案</summary>
        <div className="mt-3"><AnswerContent text={question.fullAnswer || "暂无完整答案"} /></div>
      </details>
      <div>
        <h2 className="text-lg font-medium">关键点</h2>
        {question.keyPoints.length > 0 ? (
          <ul className="mt-3 space-y-2.5 text-[0.95rem] leading-7 text-foreground/80 marker:text-brand">
            {question.keyPoints.map((point, index) => <li key={`${index}-${point}`}>• {point}</li>)}
          </ul>
        ) : <p className="mt-2 text-sm text-muted-foreground">本题暂无结构化关键点。</p>}
      </div>
      {showUnderstandingCoach ? (
        <UnderstandingCoach
          key={question.id}
          questionId={question.id}
        />
      ) : null}
    </div>
  );

  if (!collapsed) return <div className="mt-5">{content}</div>;
  return (
    <details className="mt-5 rounded-2xl border bg-card p-5">
      <summary className="cursor-pointer text-sm font-medium">查看参考答案</summary>
      <div className="mt-4">{content}</div>
    </details>
  );
}

const verdictLabels: Record<KnowledgeRecallAnalysis["verdict"], string> = {
  excellent: "掌握很好",
  mostly_correct: "大体正确",
  partial: "部分正确",
  incorrect: "需要重学",
};

export function RecallAiPanel({
  analysis,
  supplemental = false,
  coverageScore,
  effectiveCoverageScore,
  question,
}: {
  analysis: KnowledgeRecallAnalysis;
  supplemental?: boolean;
  coverageScore: number | null | undefined;
  effectiveCoverageScore: number | null | undefined;
  question: KnowledgeTrainingQuestion;
}) {
  return (
    <div className="mt-4 space-y-4 border-t pt-4 text-sm">
      <div className="rounded-2xl bg-secondary p-5">
        <p className="eyebrow">复核结论</p>
        <p className="mt-1 leading-6 text-muted-foreground">{analysis.summary}</p>
      </div>
      {supplemental ? (
        <p className="text-xs text-muted-foreground">本次实际计分为 {effectiveCoverageScore ?? coverageScore ?? 0}%；补做 AI 语义覆盖率为 {analysis.semanticScore}%。</p>
      ) : (
        <p className="text-xs text-muted-foreground">AI 语义覆盖 {analysis.semanticScore}% · {verdictLabels[analysis.verdict]}</p>
      )}
      <details className="rounded-2xl border bg-card p-5">
        <summary className="cursor-pointer font-medium">查看详细复核</summary>
        <div className="mt-4 space-y-4">
          {!supplemental ? (
            <RecallScoreComparison
              coverageScore={coverageScore}
              effectiveCoverageScore={effectiveCoverageScore}
              semanticScore={analysis.semanticScore}
              verdictLabel={verdictLabels[analysis.verdict]}
            />
          ) : null}
          {analysis.coveredPoints.length > 0 ? (
            <div>
              <p className="font-medium text-emerald-700 dark:text-emerald-400">语义已覆盖</p>
              <ul className="mt-2 space-y-2 leading-6">
                {analysis.coveredPoints.map((point) => (
                  <li key={point.index}>✓ {question.keyPoints[point.index]} — <span className="text-muted-foreground">{point.evidence}</span></li>
                ))}
              </ul>
            </div>
          ) : null}
          {analysis.missingPoints.length > 0 ? (
            <div>
              <p className="font-medium text-amber-700 dark:text-amber-400">建议补充</p>
              <ul className="mt-2 space-y-2 leading-6">
                {analysis.missingPoints.map((point) => (
                  <li key={point.index}>△ {question.keyPoints[point.index]} — <span className="text-muted-foreground">{point.guidance}</span></li>
                ))}
              </ul>
            </div>
          ) : null}
          {analysis.misconceptions.length > 0 ? (
            <div>
              <p className="font-medium text-destructive">需要纠正</p>
              <ul className="mt-2 space-y-1 text-muted-foreground">
                {analysis.misconceptions.map((item) => <li key={item}>• {item}</li>)}
              </ul>
            </div>
          ) : null}
          <div>
            <p className="font-medium">更完整的面试表达</p>
            <p className="mt-2 whitespace-pre-wrap rounded-2xl border-l-4 border-brand bg-secondary p-5 font-serif leading-8">{analysis.improvedAnswer}</p>
          </div>
        </div>
      </details>
    </div>
  );
}
