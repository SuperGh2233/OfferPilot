import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ReviewSession } from "@/components/review/review-session";
import { knowledgeQuestions, toKnowledgePlannerQuestion } from "@/lib/knowledge/catalog";
import { loginPath } from "@/lib/supabase/auth-feedback";
import { isBrowserDemoMode, isLocalDemoMode } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "八股复习 · OfferPilot" };

export default async function ReviewPage() {
  const demoMode = isBrowserDemoMode();
  let draftScope = demoMode ? "demo" : "local";
  if (!isLocalDemoMode()) {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    const userId = data?.claims?.sub;
    if (typeof userId !== "string") redirect(loginPath("/review"));
    draftScope = userId;
  }

  return (
    <div className="training-surface bg-background text-foreground">
      <ReviewSession
        key={draftScope}
        demoMode={demoMode}
        draftScope={draftScope}
        plannerQuestions={demoMode ? knowledgeQuestions.map(toKnowledgePlannerQuestion) : []}
      />
    </div>
  );
}
