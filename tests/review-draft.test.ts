import { describe, expect, it } from "vitest";
import { readReviewDraft, REVIEW_ANSWER_MAX_LENGTH, saveReviewDraft } from "../lib/knowledge/review-draft";

describe("review draft storage", () => {
  it("restores text from the same question and account until a confirmed submission clears it", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
      removeItem: (key: string) => { values.delete(key); },
    };

    expect(saveReviewDraft("first", "q1", "写到一半的答案", storage)).toBe(true);
    expect(readReviewDraft("first", "q1", storage)).toBe("写到一半的答案");
    expect(readReviewDraft("first", "q2", storage)).toBe("");
    expect(readReviewDraft("second", "q1", storage)).toBe("");

    saveReviewDraft("first", "q2", "字".repeat(REVIEW_ANSWER_MAX_LENGTH + 1), storage);
    expect(readReviewDraft("first", "q2", storage)).toHaveLength(REVIEW_ANSWER_MAX_LENGTH);
    saveReviewDraft("first", "q1", "", storage);
    expect(readReviewDraft("first", "q1", storage)).toBe("");
    expect(readReviewDraft("first", "q2", storage)).toHaveLength(REVIEW_ANSWER_MAX_LENGTH);
  });

  it("handles unavailable browser storage without blocking the answer form", () => {
    const unavailable = () => { throw new Error("Storage unavailable"); };
    const storage = { getItem: unavailable, setItem: unavailable, removeItem: unavailable };
    expect(readReviewDraft("account", "question", storage)).toBe("");
    expect(saveReviewDraft("account", "question", "answer", storage)).toBe(false);
  });
});
