"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { createUndoWindow } from "@/lib/training/undo-window";

const UNDO_DELAY_MS = 5_000;

/** 离开页面或切到后台时立即写入，避免待提交的记录丢失。 */
export function useUndoWindow() {
  const [label, setLabel] = useState<string | null>(null);
  const [controls] = useState(() => createUndoWindow(UNDO_DELAY_MS, setLabel));

  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === "hidden") controls.flush();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", controls.flush);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", controls.flush);
      controls.flush();
    };
  }, [controls]);

  return { label, ...controls };
}

export function UndoBar({ label, onUndo, onConfirm }: { label: string; onUndo: () => void; onConfirm: () => void }) {
  return (
    <div className="flex items-center gap-2 rounded-2xl border bg-card p-2 pl-3 shadow-sm">
      <p className="min-w-0 flex-1 text-sm leading-5" role="status">
        <span className="block font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">5 秒后记录</span>
      </p>
      <Button className="h-11 shrink-0 rounded-full px-4" onClick={onUndo} type="button" variant="outline">撤销</Button>
      <Button className="h-11 shrink-0 rounded-full px-4" onClick={onConfirm} type="button">立即记录</Button>
    </div>
  );
}
