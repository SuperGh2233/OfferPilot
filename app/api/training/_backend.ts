import type { AlgorithmCodeAnalysis } from "@/lib/ai/code-analysis";
import { getLocalTrainingDatabase } from "@/lib/local-database";
import type { DemoProfile } from "@/lib/profile/demo-store";
import { isLocalDatabaseMode } from "@/lib/supabase/env";
import {
  cancelCloudAlgorithmAttempt,
  completeCloudAlgorithmAttempt,
  importCloudAlgorithms,
  loadCloudTrainingSnapshot,
  recordCloudKnowledgeAttempt,
  saveCloudAlgorithmAnalysis,
  setCloudPlanPaused,
  startCloudAlgorithmAttempt,
  updateCloudProfile,
  type CompleteCloudAlgorithmInput,
  type RecordCloudKnowledgeInput,
} from "@/lib/supabase/training";

import { authenticatedTrainingContext } from "./_shared";

type LocalDb = ReturnType<typeof getLocalTrainingDatabase>;

/** One storage-agnostic surface so route handlers never branch on local vs cloud mode. */
export type TrainingBackend = {
  loadSnapshot(): Promise<ReturnType<LocalDb["loadSnapshot"]>>;
  startAlgorithm(problemId: string, startedAt: Date): Promise<ReturnType<LocalDb["startAlgorithm"]>>;
  cancelAlgorithm(attemptId: string, problemId: string): Promise<void>;
  importAlgorithms(problemIds: string[]): Promise<ReturnType<LocalDb["importAlgorithms"]>>;
  completeAlgorithm(input: CompleteCloudAlgorithmInput): Promise<ReturnType<LocalDb["completeAlgorithm"]>>;
  saveAlgorithmAnalysis(input: { attemptId: string; problemId: string; aiAnalysis: AlgorithmCodeAnalysis }):
    Promise<ReturnType<LocalDb["saveAlgorithmAnalysis"]>>;
  recordKnowledge(input: RecordCloudKnowledgeInput): Promise<ReturnType<LocalDb["recordKnowledge"]>>;
  setPlanPaused(paused: boolean): Promise<ReturnType<LocalDb["setPlanPaused"]>>;
  updateProfile(profile: DemoProfile): Promise<ReturnType<LocalDb["updateProfile"]>>;
};

function localBackend(): TrainingBackend {
  const db = getLocalTrainingDatabase();
  return {
    loadSnapshot: async () => db.loadSnapshot(),
    startAlgorithm: async (problemId, startedAt) => db.startAlgorithm(problemId, startedAt),
    cancelAlgorithm: async (attemptId, problemId) => { db.cancelAlgorithm(attemptId, problemId); },
    importAlgorithms: async (problemIds) => db.importAlgorithms(problemIds),
    completeAlgorithm: async (input) => db.completeAlgorithm(input),
    saveAlgorithmAnalysis: async (input) => db.saveAlgorithmAnalysis(input),
    recordKnowledge: async (input) => db.recordKnowledge(input),
    setPlanPaused: async (paused) => db.setPlanPaused(paused),
    updateProfile: async (profile) => db.updateProfile(profile),
  };
}

type CloudClient = NonNullable<Awaited<ReturnType<typeof authenticatedTrainingContext>>>["client"];

function cloudBackend(client: CloudClient, userId: string): TrainingBackend {
  return {
    loadSnapshot: () => loadCloudTrainingSnapshot(client, userId),
    startAlgorithm: (problemId, startedAt) => startCloudAlgorithmAttempt(client, userId, problemId, startedAt),
    cancelAlgorithm: async (attemptId, problemId) => {
      await cancelCloudAlgorithmAttempt(client, userId, { attemptId, problemId });
    },
    importAlgorithms: (problemIds) => importCloudAlgorithms(client, userId, problemIds),
    completeAlgorithm: (input) => completeCloudAlgorithmAttempt(client, userId, input),
    saveAlgorithmAnalysis: (input) => saveCloudAlgorithmAnalysis(client, userId, input),
    recordKnowledge: (input) => recordCloudKnowledgeAttempt(client, userId, input),
    setPlanPaused: (paused) => setCloudPlanPaused(client, userId, paused),
    updateProfile: (profile) => updateCloudProfile(client, userId, profile),
  };
}

/** Returns the backend for this request, or null when a cloud request is unauthenticated. */
export async function trainingBackend(): Promise<TrainingBackend | null> {
  if (isLocalDatabaseMode()) return localBackend();
  const context = await authenticatedTrainingContext();
  return context ? cloudBackend(context.client, context.userId) : null;
}
