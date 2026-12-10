export const REVIEW_ANSWER_MAX_LENGTH = 5_000;

type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function draftKey(scope: string, questionId: string) {
  return `offerpilot:review-draft:${encodeURIComponent(scope)}:${encodeURIComponent(questionId)}`;
}

export function readReviewDraft(scope: string, questionId: string, storage?: DraftStorage) {
  try {
    const store = storage ?? window.localStorage;
    return store.getItem(draftKey(scope, questionId))?.slice(0, REVIEW_ANSWER_MAX_LENGTH) ?? "";
  } catch {
    return "";
  }
}

export function saveReviewDraft(scope: string, questionId: string, answer: string, storage?: DraftStorage) {
  try {
    const store = storage ?? window.localStorage;
    const key = draftKey(scope, questionId);
    if (answer) store.setItem(key, answer.slice(0, REVIEW_ANSWER_MAX_LENGTH));
    else store.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
