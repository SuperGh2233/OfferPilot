import type { AlgorithmCodeAnalysis } from "@/lib/ai/code-analysis";

const solutionTypeLabels: Record<AlgorithmCodeAnalysis["solutionType"], string> = {
  brute_force: "暴力枚举",
  hashing: "哈希",
  two_pointers: "双指针",
  sliding_window: "滑动窗口",
  binary_search: "二分查找",
  dynamic_programming: "动态规划",
  graph_tree: "图 / 树",
  other: "其他",
};

export function CodeAnalysisPanel({ analysis }: { analysis: AlgorithmCodeAnalysis }) {
  return (
    <div className="mt-4 space-y-4 border-t pt-4 text-sm">
      <div className="grid gap-3 sm:grid-cols-3">
        <Metric label="解法类型" value={solutionTypeLabels[analysis.solutionType]} />
        <Metric label="时间复杂度" value={analysis.complexity.time} />
        <Metric label="空间复杂度" value={analysis.complexity.space} />
      </div>
      <div>
        <p className="font-medium">思路小结</p>
        <p className="mt-1 text-muted-foreground">{analysis.summary}</p>
      </div>
      <AnalysisList items={analysis.goodPoints} title="做得好的地方" />
      <AnalysisList items={analysis.mistakes} title="需要留意" />
      <AnalysisList items={analysis.minimalChanges} title="最小修改建议" />
      {analysis.javaBasics?.length ? (
        <section>
          <p className="font-medium">本题 Java 基础语法</p>
          <p className="mt-1 text-xs text-muted-foreground">只整理这次代码实际涉及的方法，方便针对性复习。</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {analysis.javaBasics.map((item) => (
              <article className="rounded-2xl border bg-muted/30 p-4" key={`${item.name}-${item.syntax}`}>
                <code className="font-semibold text-foreground">{item.name}</code>
                <p className="mt-2 text-muted-foreground">{item.purpose}</p>
                <pre className="mt-3 overflow-x-auto rounded-lg bg-background p-3 text-xs"><code>{item.syntax}</code></pre>
                <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-lg bg-background p-3 text-xs"><code>{item.example}</code></pre>
                <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">易错点：{item.pitfall}</p>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function AnalysisList({ items, title }: { items: readonly string[]; title: string }) {
  if (items.length === 0) return null;
  return (
    <div>
      <p className="font-medium">{title}</p>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-muted-foreground">
        {items.map((item, index) => <li key={`${title}-${index}`}>{item}</li>)}
      </ul>
    </div>
  );
}

export function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border bg-muted/30 p-4">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-2 break-words text-sm font-semibold">{value}</p>
    </div>
  );
}
