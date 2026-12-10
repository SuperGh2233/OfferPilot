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

/** “想不起来”会记一次空回忆并清掉草稿，已经写了内容时必须先确认。 */
export function confirmGiveUp(answer: string, confirm: (message: string) => boolean) {
  return !answer.trim() || confirm("已经写的内容会被丢弃，本次按“想不起来”记录且无法撤销。确定吗？");
}
