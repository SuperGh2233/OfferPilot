import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { planStartChangeWarning } from "../lib/profile/plan-start";
import type { CloudTrainingSnapshot } from "../lib/supabase/training";
import { buildTrainingExport } from "../lib/training/export";
import { createUndoWindow } from "../lib/training/undo-window";

describe("undo window", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("writes only after the delay", () => {
    const run = vi.fn();
    createUndoWindow(5_000, () => {}).schedule("完全不懂", run);
    vi.advanceTimersByTime(4_999);
    expect(run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("never writes a cancelled action and clears the label", () => {
    const run = vi.fn();
    const onChange = vi.fn();
    const undo = createUndoWindow(5_000, onChange);
    undo.schedule("完全不懂", run);
    undo.cancel();
    vi.advanceTimersByTime(10_000);
    expect(run).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("writes exactly once when flushed early, ignoring a second pick while pending", () => {
    const first = vi.fn();
    const second = vi.fn();
    const undo = createUndoWindow(5_000, () => {});
    undo.schedule("a", first);
    undo.schedule("b", second);
    undo.flush();
    undo.flush();
    vi.advanceTimersByTime(10_000);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });
});

describe("plan start date change", () => {
  it("is silent when the date is unchanged", () => {
    expect(planStartChangeWarning("2026-12-01", "2026-12-01", "2026-12-11")).toBeNull();
  });

  it("explains each kind of change", () => {
    expect(planStartChangeWarning("2026-12-01", "2030-01-01", "2026-12-11")).toContain("未来日期");
    expect(planStartChangeWarning("2026-12-01", "2026-12-05", "2026-12-11")).toContain("不再计入欠账");
    expect(planStartChangeWarning("2026-12-01", "2026-11-01", "2026-12-11")).toContain("补排任务");
  });
});

describe("training export", () => {
  it("contains the profile and both training histories", () => {
    const snapshot = { profile: { displayName: "a", timeZone: "Asia/Shanghai" }, algorithm: { attempts: [1] }, knowledge: { attempts: [2] } };
    const file = buildTrainingExport(snapshot as unknown as CloudTrainingSnapshot, new Date("2026-12-10T19:00:00Z"));
    expect(file.fileName).toBe("offerpilot-2026-12-11.json");
    expect(JSON.parse(file.content)).toMatchObject({ format: "offerpilot-training", version: 1, ...snapshot });
  });
});
