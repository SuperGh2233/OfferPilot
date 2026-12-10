"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { getAlgorithmTrainingDateKey } from "../algorithm/demo-store";
import type { CloudTrainingSnapshot } from "./training";
import { applyTrainingMutation, type TrainingMutation } from "./training-mutation";
import { loadCloudSnapshot } from "./training-client";
import { browserTrainingSessionScope } from "./training-session";

// Kept in memory across client-side navigation so a page can render at once and
// revalidate in the background. The version is shared by every hook instance, so
// a slow request from an earlier page cannot overwrite a newer write.
let cachedSnapshot: { scope: string; value: CloudTrainingSnapshot } | null = null;
let snapshotVersion = 0;
let loginGeneration = 0;

function readCachedSnapshot(scope: string | null) {
  return cachedSnapshot?.scope === scope ? cachedSnapshot.value : null;
}

/** Must run whenever the signed-in account can change. */
export function clearCloudTrainingCache() {
  cachedSnapshot = null;
  snapshotVersion += 1;
  loginGeneration += 1;
}

export function useCloudTrainingSnapshot(
  enabled: boolean,
  onSnapshot?: (snapshot: CloudTrainingSnapshot) => void,
) {
  const [session] = useState(() => ({
    scope: enabled ? browserTrainingSessionScope() : null,
    generation: loginGeneration,
  }));
  const [snapshot, setSnapshotState] = useState(() => readCachedSnapshot(session.scope));
  const snapshotRef = useRef(snapshot);
  const requestVersionRef = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const refreshRef = useRef<(() => Promise<CloudTrainingSnapshot | null>) | null>(null);
  const onSnapshotRef = useRef(onSnapshot);

  useEffect(() => {
    onSnapshotRef.current = onSnapshot;
  }, [onSnapshot]);

  const isCurrentSession = useCallback(() => (
    enabled && session.generation === loginGeneration && session.scope === browserTrainingSessionScope()
  ), [enabled, session]);

  const showSnapshot = useCallback((value: CloudTrainingSnapshot) => {
    snapshotRef.current = value;
    setSnapshotState(value);
    onSnapshotRef.current?.(value);
  }, []);

  const setSnapshot = useCallback((value: CloudTrainingSnapshot) => {
    if (!isCurrentSession()) return;
    if (session.scope) {
      snapshotVersion += 1;
      cachedSnapshot = { scope: session.scope, value };
    }
    showSnapshot(value);
  }, [isCurrentSession, session.scope, showSnapshot]);

  const applyMutation = useCallback((mutation: TrainingMutation) => {
    if (!isCurrentSession()) return;
    const current = readCachedSnapshot(session.scope) ?? snapshotRef.current;
    if (!current) {
      // A write may already have committed; do not claim that it failed.
      void refreshRef.current?.();
      return;
    }
    setSnapshot(applyTrainingMutation(current, mutation));
  }, [isCurrentSession, session.scope, setSnapshot]);

  const refresh = useCallback(async () => {
    if (!isCurrentSession()) return null;
    const requestVersion = ++requestVersionRef.current;
    const startVersion = snapshotVersion;
    const startSnapshot = snapshotRef.current;
    const snapshotMoved = () => session.scope
      ? startVersion !== snapshotVersion
      : startSnapshot !== snapshotRef.current;
    setError(null);
    try {
      const value = await loadCloudSnapshot();
      // A mutation/import or newer refresh won the race: never overwrite it
      // with a snapshot taken before that write.
      if (!isCurrentSession() || requestVersion !== requestVersionRef.current) return null;
      if (snapshotMoved()) {
        const latest = readCachedSnapshot(session.scope) ?? snapshotRef.current;
        if (latest) showSnapshot(latest);
        return latest;
      }
      setSnapshot(value);
      return value;
    } catch (loadError) {
      if (isCurrentSession() && requestVersion === requestVersionRef.current && !snapshotMoved()) {
        setError(
          loadError instanceof Error
            ? loadError.message
            : "读取云端训练数据失败。",
        );
      }
      return null;
    }
  }, [isCurrentSession, session.scope, setSnapshot, showSnapshot]);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  useEffect(() => {
    if (!enabled) return;
    const initialLoad = window.setTimeout(() => {
      if (!isCurrentSession()) return;
      const cached = readCachedSnapshot(session.scope);
      if (cached) showSnapshot(cached);
      void refresh();
    }, 0);
    return () => window.clearTimeout(initialLoad);
  }, [enabled, isCurrentSession, refresh, session.scope, showSnapshot]);

  const timeZone = snapshot?.profile.timeZone;
  useEffect(() => {
    if (!enabled || !timeZone) return;
    let dateKey = getAlgorithmTrainingDateKey(new Date(), timeZone);
    const checkDate = () => {
      const nextDateKey = getAlgorithmTrainingDateKey(new Date(), timeZone);
      if (nextDateKey === dateKey) return;
      dateKey = nextDateKey;
      void refresh();
    };
    const interval = window.setInterval(checkDate, 30_000);
    window.addEventListener("focus", checkDate);
    document.addEventListener("visibilitychange", checkDate);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", checkDate);
      document.removeEventListener("visibilitychange", checkDate);
    };
  }, [enabled, refresh, timeZone]);

  return { applyMutation, error, refresh, setError, setSnapshot, snapshot };
}
