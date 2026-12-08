import { redirect } from "next/navigation";
import { signOut } from "@/app/dashboard/actions";
import { DashboardOverview } from "@/components/dashboard/dashboard-overview";
import { Button } from "@/components/ui/button";
import { algorithmCatalog, toAlgorithmPlannerProblem } from "@/lib/algorithm/catalog";
import {
  knowledgeQuestions,
  knowledgeTopics,
  toKnowledgePlannerQuestion,
} from "@/lib/knowledge/catalog";
import { isBrowserDemoMode, isLocalDemoMode } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

export default async function DashboardPage() {
  const localMode = isLocalDemoMode();
  const demoMode = isBrowserDemoMode();

  if (!localMode) {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();

    if (!data?.claims) {
      redirect("/login");
    }
  }

  return (
    <div className="training-surface bg-background text-foreground">
      <main className="mx-auto flex min-h-[calc(100dvh-var(--app-header-height))] w-full max-w-2xl flex-col px-5 py-8 sm:px-8 sm:py-16">
        <header className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">今日训练</h1>
          {localMode ? (
            <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-medium text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
              {demoMode ? "浏览器演示模式" : "本地数据库模式"}
            </span>
          ) : (
            <form action={signOut}>
              <Button className="min-h-11 text-muted-foreground" type="submit" variant="ghost">退出登录</Button>
            </form>
          )}
        </header>

        <DashboardOverview
          algorithmProblems={algorithmCatalog.map(toAlgorithmPlannerProblem)}
          demoMode={demoMode}
          knowledgeQuestions={knowledgeQuestions.map((question) => ({
            ...toKnowledgePlannerQuestion(question),
            topicId: question.topicId,
          }))}
          topics={knowledgeTopics.map(({ id, name, category }) => ({ id, name, category }))}
        />
      </main>
    </div>
  );
}
