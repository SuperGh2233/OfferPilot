import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { AlgorithmFeedbackForm } from "../components/algorithm/algorithm-feedback-form";
import { confirmGiveUp } from "../lib/knowledge/review-draft";

describe("giving up on a recall", () => {
  it("does not ask when nothing has been written", () => {
    const confirm = vi.fn(() => false);
    expect(confirmGiveUp("   ", confirm)).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("keeps the written answer unless the user confirms", () => {
    expect(confirmGiveUp("写了一半", () => false)).toBe(false);
    expect(confirmGiveUp("写了一半", () => true)).toBe(true);
  });
});

describe("algorithm feedback", () => {
  it("has no preselected result or independence and requires both", () => {
    const noop = () => {};
    const html = renderToStaticMarkup(
      <AlgorithmFeedbackForm codeEditor={null} durationSeconds={1} independence="" mistakeTags={[]}
        onIndependenceChange={noop} onResultChange={noop} onSubmit={noop} onToggleMistakeTag={noop}
        onWaCountChange={noop} result="" saving={false} waCount="0" />,
    );
    for (const id of ["result", "independence"]) {
      const select = html.match(new RegExp(`<select[^>]*id="${id}"[^>]*>.*?</select>`))?.[0] ?? "";
      expect(select).toContain("required");
      expect(select).toMatch(/<option value="" disabled="" selected="">请选择/);
    }
  });
});
