import { describe, expect, it } from "vitest";

import { algorithmCatalog, toAlgorithmPlannerProblem } from "../lib/algorithm/catalog";
import { loadDemoAlgorithmTraining, loadDemoKnowledgeTraining } from "../lib/demo/local-training";
import { knowledgeQuestions, toKnowledgePlannerQuestion } from "../lib/knowledge/catalog";
import { KNOWLEDGE_DEMO_STORAGE_KEY } from "../lib/knowledge/demo-store";
import { createDemoProfile, saveDemoProfile } from "../lib/profile/demo-store";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

const problems = algorithmCatalog.map(toAlgorithmPlannerProblem);
const questions = knowledgeQuestions.map(toKnowledgePlannerQuestion);
const now = new Date("2026-09-20T04:00:00.000Z");

describe("browser demo training loaders", () => {
  it("starts first-time knowledge data on the profile plan start, not on the first visit", () => {
    const storage = memoryStorage();
    expect(saveDemoProfile(storage, { ...createDemoProfile("2026-09-06"), timeZone: "America/Los_Angeles" })).toBe(true);

    const knowledge = loadDemoKnowledgeTraining(storage, questions, now);

    expect(knowledge.data.planStartDate).toBe("2026-09-06");
    expect(knowledge.currentWeek).toBe(2);
    expect(knowledge.saved).toBe(true);
    expect(JSON.parse(storage.getItem(KNOWLEDGE_DEMO_STORAGE_KEY)!).planStartDate).toBe("2026-09-06");
  });

  it("keeps an existing training history on its own plan start", () => {
    const storage = memoryStorage();
    loadDemoAlgorithmTraining(storage, problems, now);
    const firstStart = loadDemoAlgorithmTraining(storage, problems, now).data.planStartDate;
    expect(saveDemoProfile(storage, createDemoProfile("2026-08-01"))).toBe(true);

    const reloaded = loadDemoAlgorithmTraining(storage, problems, now);

    expect(Object.keys(reloaded.data.dailyTasks).length).toBeGreaterThan(0);
    expect(reloaded.data.planStartDate).toBe(firstStart);
  });

  it("is idempotent once today's tasks exist", () => {
    const storage = memoryStorage();
    const first = loadDemoAlgorithmTraining(storage, problems, now);
    const second = loadDemoAlgorithmTraining(storage, problems, now);
    expect(second.data).toEqual(first.data);
    expect(second.tasks).toEqual(first.tasks);
  });
});
