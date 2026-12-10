import type { FormEvent, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import type { AlgorithmIndependence, AlgorithmMistakeTag, AlgorithmResult } from "@/lib/mastery/algorithm";

const resultOptions: readonly {
  value: AlgorithmResult;
  label: string;
  description: string;
}[] = [
  {
    value: "first_ac",
    label: "一次 AC",
    description: "独立完成并通过",
  },
  {
    value: "wa_then_ac",
    label: "先错后 AC",
    description: "经历错误后通过",
  },
  {
    value: "failed",
    label: "未通过",
    description: "没有完成或仍未通过",
  },
];

const independenceOptions: readonly {
  value: AlgorithmIndependence;
  label: string;
}[] = [
  { value: "independent", label: "完全独立" },
  { value: "small_hint", label: "看了小提示" },
  { value: "solution_hint", label: "看过思路" },
  { value: "full_solution", label: "看完整题解" },
];

const mistakeTagOptions: readonly {
  value: AlgorithmMistakeTag;
  label: string;
}[] = [
  { value: "no_idea", label: "没有思路" },
  { value: "wrong_idea", label: "思路错误" },
  { value: "boundary", label: "边界条件" },
  { value: "pointer", label: "指针处理" },
  { value: "state", label: "状态转移" },
  { value: "java_syntax", label: "Java 语法" },
  { value: "java_api", label: "Java API" },
  { value: "data_structure", label: "数据结构" },
  { value: "complexity", label: "复杂度判断" },
  { value: "careless", label: "粗心失误" },
];

export function formatDuration(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

export function AlgorithmFeedbackForm({
  codeEditor,
  durationSeconds,
  independence,
  mistakeTags,
  onIndependenceChange,
  onResultChange,
  onSubmit,
  onToggleMistakeTag,
  onWaCountChange,
  result,
  saving,
  waCount,
}: {
  codeEditor: ReactNode;
  durationSeconds: number;
  independence: AlgorithmIndependence | "";
  mistakeTags: readonly AlgorithmMistakeTag[];
  onIndependenceChange: (value: AlgorithmIndependence) => void;
  onResultChange: (value: AlgorithmResult) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onToggleMistakeTag: (tag: AlgorithmMistakeTag) => void;
  onWaCountChange: (value: string) => void;
  result: AlgorithmResult | "";
  saving: boolean;
  waCount: string;
}) {
  return (
    <form className="mt-7 space-y-7" onSubmit={onSubmit}>
      <div className="rounded-2xl border bg-secondary/60 p-5 text-sm">
        <div className="flex items-center justify-between gap-3">
          <span className="eyebrow">本次用时</span>
          <span className="font-mono text-2xl font-medium tabular-nums">{formatDuration(durationSeconds)}</span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">反馈大约 10 秒完成，提交后会立即更新 mastery 和下次复习时间。</p>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <label className="grid gap-2 text-sm font-medium text-foreground/80" htmlFor="result">
          结果
          <select className="h-11 rounded-xl border bg-card px-3.5 font-normal outline-none focus-visible:ring-3 focus-visible:ring-ring/50" id="result" required onChange={(event) => onResultChange(event.target.value as AlgorithmResult)} value={result}>
            <option value="" disabled>请选择</option>
            {resultOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label} · {option.description}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-2 text-sm font-medium text-foreground/80" htmlFor="independence">
          独立性
          <select className="h-11 rounded-xl border bg-card px-3.5 font-normal outline-none focus-visible:ring-3 focus-visible:ring-ring/50" id="independence" required onChange={(event) => onIndependenceChange(event.target.value as AlgorithmIndependence)} value={independence}>
            <option value="" disabled>请选择</option>
            {independenceOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <label className="grid max-w-xs gap-2 text-sm font-medium text-foreground/80" htmlFor="wa-count">
        WA 次数（3 表示 3+）
        <select className="h-11 rounded-xl border bg-card px-3.5 font-normal outline-none focus-visible:ring-3 focus-visible:ring-ring/50" id="wa-count" onChange={(event) => onWaCountChange(event.target.value)} value={waCount}>
          <option value="0">0</option>
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3">3+</option>
        </select>
      </label>

      <fieldset>
        <legend className="text-sm font-medium text-foreground/80">错误标签（可选）</legend>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {mistakeTagOptions.map((option) => (
            <label className="flex min-h-11 items-center gap-2 rounded-full border bg-card px-4 text-sm transition-colors hover:bg-accent has-checked:border-brand has-checked:bg-brand/10 has-checked:font-medium" key={option.value}>
              <input checked={mistakeTags.includes(option.value)} className="size-4 accent-[var(--brand)]" onChange={() => onToggleMistakeTag(option.value)} type="checkbox" />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {codeEditor}

      <div className="flex flex-col-reverse gap-3 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-muted-foreground">先按确定性规则保存分数、mastery 和复习间隔；AI 复盘不会阻塞保存。</p>
        <Button className="h-11 rounded-full px-6" disabled={saving} type="submit">{saving ? "保存中…" : "保存本次反馈"}</Button>
      </div>
    </form>
  );
}
