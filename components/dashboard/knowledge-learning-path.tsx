export type KnowledgeLearningPathItem = {
  topicId: string;
  name: string;
  category: string;
  depth: number;
  status: "ready" | "blocked";
  missingPrerequisiteNames: readonly string[];
};

export function KnowledgeLearningPath({
  items,
}: {
  items: readonly KnowledgeLearningPathItem[];
}) {
  const ready = items.filter((item) => item.status === "ready").slice(0, 4);
  const blocked = items.filter((item) => item.status === "blocked").slice(0, 4);

  return (
    <section className="rounded-3xl border bg-card p-5 sm:p-6">
      <h2 className="font-serif text-xl font-medium">当前学习路径</h2>
      <p className="mt-1 text-sm text-muted-foreground">先掌握基础主题，再解锁后续新题。到期复习可随时继续。</p>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border bg-emerald-50/60 p-5 dark:bg-emerald-950/20">
          <h3 className="font-medium text-emerald-900 dark:text-emerald-200">现在可以继续学</h3>
          <div className="mt-3 space-y-2">
            {ready.length > 0 ? ready.map((item) => (
              <div className="flex items-center justify-between gap-3" key={item.topicId}>
                <div>
                  <p className="text-sm font-medium">{item.name}</p>
                  <p className="text-xs text-muted-foreground">{item.category}</p>
                </div>
                <span className="text-xs text-emerald-700 dark:text-emerald-300">层级 {item.depth}</span>
              </div>
            )) : (
              <p className="text-sm text-muted-foreground">当前没有可继续学习的核心主题。</p>
            )}
          </div>
        </div>

        <div className="rounded-2xl border bg-secondary/50 p-5">
          <h3 className="font-medium">尚未解锁</h3>
          <div className="mt-3 space-y-3">
            {blocked.length > 0 ? blocked.map((item) => (
              <div key={item.topicId}>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium">{item.name}</p>
                  <span className="text-xs text-muted-foreground">{item.category}</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  先完成：{item.missingPrerequisiteNames.join("、")}
                </p>
              </div>
            )) : (
              <p className="text-sm text-muted-foreground">当前没有被前置知识阻塞的核心 Topic。</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
