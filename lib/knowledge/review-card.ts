import type { KnowledgeSelfRating } from "../mastery/knowledge";
import type { KnowledgeKeywordAliases, KnowledgePointWeights } from "./match";

/** The minimum a review card needs to show, score a recall and learn a new question. */
export type KnowledgeReviewCard = {
  id: string;
  category: string;
  topic: string;
  question: string;
  shortAnswer: string;
  keyPoints: readonly string[];
  keywordAliases: KnowledgeKeywordAliases;
  keyPointWeights: KnowledgePointWeights;
};

/** Self-assessment after reading a new answer; shared by the detail page and review deck. */
export const KNOWLEDGE_SELF_RATINGS: readonly { value: KnowledgeSelfRating; label: string; mastery: number }[] = [
  { value: 1, label: "完全不懂", mastery: 15 },
  { value: 2, label: "有点理解", mastery: 30 },
  { value: 3, label: "基本理解", mastery: 45 },
  { value: 4, label: "很熟悉", mastery: 55 },
];
