import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { ReviewSession } from "@/components/review/review-session";
import { knowledgeQuestions, toKnowledgePlannerQuestion } from "@/lib/knowledge/catalog";
import { isBrowserDemoMode, isLocalDemoMode } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "八股复习 · OfferPilot" };

export default async function ReviewPage() {
  if (!isLocalDemoMode()) {
    const supabase = await createClient();
    const { data } = await supabase.auth.getClaims();
    if (!data?.claims) redirect("/login");
  }

  return (
    <ReviewSession
      demoMode={isBrowserDemoMode()}
      plannerQuestions={knowledgeQuestions.map(toKnowledgePlannerQuestion)}
    />
  );
}
