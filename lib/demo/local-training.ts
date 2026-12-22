import {
  ALGORITHM_DEMO_CHANGED_EVENT,
  ensureTodayAlgorithmTasks,
  loadAlgorithmDemoData,
  saveAlgorithmDemoData,
  type AlgorithmDemoData,
} from "../algorithm/demo-store";
import {
  ensureTodayKnowledgeTasks,
  KNOWLEDGE_DEMO_CHANGED_EVENT,
  loadKnowledgeDemoData,
  saveKnowledgeDemoData,
  type KnowledgeDemoData,
} from "../knowledge/demo-store";
import type { AlgorithmPlannerProblem } from "../planner/algorithm";
import type { KnowledgePlannerQuestion } from "../planner/knowledge";
import { loadDemoProfile, PROFILE_DEMO_CHANGED_EVENT, type DemoProfile } from "../profile/demo-store";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

/**
 * The profile owns the plan start date. Demo data older than the profile feature
 * has no saved profile, so it falls back to the algorithm plan start, as Settings does.
 */
export function loadDemoTrainingProfile(storage: StorageLike, now: Date = new Date()): DemoProfile {
  return loadDemoProfile(storage, loadAlgorithmDemoData(storage, now).planStartDate);
}

function isEmptyAlgorithmData(data: AlgorithmDemoData) {
  return data.attempts.length === 0
    && Object.keys(data.states).length === 0
    && Object.keys(data.activeAttempts).length === 0
    && Object.keys(data.dailyTasks).length === 0;
}

function isEmptyKnowledgeData(data: KnowledgeDemoData) {
  return data.attempts.length === 0
    && Object.keys(data.states).length === 0
    && Object.keys(data.dailyTasks).length === 0;
}

function planOptions(profile: DemoProfile, kind: "algorithm" | "knowledge") {
  return {
    newCount: kind === "algorithm" ? profile.dailyNewAlgorithmCount : profile.dailyNewKnowledgeCount,
    reviewCount: kind === "algorithm" ? profile.dailyReviewAlgorithmCount : profile.dailyReviewKnowledgeCount,
    timeZone: profile.timeZone,
    pausePeriods: profile.pausePeriods ?? [],
  };
}

/**
 * Loads browser demo algorithm data, generates today's tasks and persists any change.
 * Data with no training yet adopts the profile plan start, so weeks match Settings,
 * cloud and SQLite modes instead of starting on the day the page was first opened.
 */
export function loadDemoAlgorithmTraining(
  storage: StorageLike,
  problems: readonly AlgorithmPlannerProblem[],
  now: Date = new Date(),
) {
  const loaded = loadAlgorithmDemoData(storage, now);
  const profile = loadDemoProfile(storage, loaded.planStartDate);
  const aligned = isEmptyAlgorithmData(loaded) && loaded.planStartDate !== profile.planStartDate
    ? { ...loaded, planStartDate: profile.planStartDate }
    : loaded;
  const ensured = ensureTodayAlgorithmTasks(aligned, problems, now, planOptions(profile, "algorithm"));
  const saved = ensured.data === loaded || saveAlgorithmDemoData(storage, ensured.data);
  return { ...ensured, profile, saved };
}

/** Knowledge counterpart of {@link loadDemoAlgorithmTraining}. */
export function loadDemoKnowledgeTraining(
  storage: StorageLike,
  questions: readonly KnowledgePlannerQuestion[],
  now: Date = new Date(),
) {
  const profile = loadDemoTrainingProfile(storage, now);
  const loaded = loadKnowledgeDemoData(storage, profile.planStartDate, profile.timeZone);
  const aligned = isEmptyKnowledgeData(loaded) && loaded.planStartDate !== profile.planStartDate
    ? { ...loaded, planStartDate: profile.planStartDate }
    : loaded;
  const ensured = ensureTodayKnowledgeTasks(aligned, questions, now, planOptions(profile, "knowledge"));
  const saved = ensured.data === loaded || saveKnowledgeDemoData(storage, ensured.data);
  return { ...ensured, profile, saved };
}

export type DemoTrainingTopic = "algorithm" | "knowledge";

/**
 * Re-runs `listener` whenever demo data may have changed: other tabs, in-page writes,
 * profile edits, regaining focus, and once a minute for the 03:00 day rollover.
 * The first run is deferred one tick so callers may set React state from it.
 */
export function subscribeDemoTraining(topics: readonly DemoTrainingTopic[], listener: () => void) {
  const windowEvents = [
    "storage",
    "focus",
    PROFILE_DEMO_CHANGED_EVENT,
    ...(topics.includes("algorithm") ? [ALGORITHM_DEMO_CHANGED_EVENT] : []),
    ...(topics.includes("knowledge") ? [KNOWLEDGE_DEMO_CHANGED_EVENT] : []),
  ];
  const initial = window.setTimeout(listener, 0);
  const timer = window.setInterval(listener, 60_000);
  for (const event of windowEvents) window.addEventListener(event, listener);
  document.addEventListener("visibilitychange", listener);
  return () => {
    window.clearTimeout(initial);
    window.clearInterval(timer);
    for (const event of windowEvents) window.removeEventListener(event, listener);
    document.removeEventListener("visibilitychange", listener);
  };
}
