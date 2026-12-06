import { isLocalDemoMode } from "../supabase/env";

export const DEFAULT_AI_DAILY_REQUEST_LIMIT = 30;
const MAX_AI_DAILY_REQUEST_LIMIT = 10_000;

/** Missing-function codes from PostgREST/Postgres while the quota migration is not yet applied. */
const MISSING_RPC_CODES = new Set(["PGRST202", "42883"]);

export class AiQuotaUnavailableError extends Error {}

export type AiQuotaResult = { allowed: true; remaining: number } | { allowed: false; limit: number };

/** Server-funded requests per user per day; `0` disables server AI, invalid values use the default. */
export function aiDailyRequestLimit(env: Partial<Record<string, string | undefined>> = process.env): number {
  const raw = env.AI_DAILY_REQUEST_LIMIT?.trim();
  if (!raw) return DEFAULT_AI_DAILY_REQUEST_LIMIT;
  const value = Number(raw);
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_AI_DAILY_REQUEST_LIMIT
    ? value
    : DEFAULT_AI_DAILY_REQUEST_LIMIT;
}

function shanghaiDay(now: Date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(now);
}

const localUsage = new Map<string, number>();

/** Test helper: local demo usage lives in process memory. */
export function resetLocalAiQuota() {
  localUsage.clear();
}

/**
 * Reserves one server-funded AI request for `scope`.
 * Cloud usage is counted atomically by the `consume_ai_quota` RPC; local demo
 * mode counts in memory. If the migration has not been applied yet the request
 * is allowed and a warning is logged; any other counting failure throws so an
 * outage can never turn into unlimited spend.
 */
export async function consumeAiQuota(scope: string, limit: number, now = new Date()): Promise<AiQuotaResult> {
  if (limit <= 0) return { allowed: false, limit };

  if (isLocalDemoMode()) {
    const key = `${scope}\u0000${shanghaiDay(now)}`;
    const used = localUsage.get(key) ?? 0;
    if (used >= limit) return { allowed: false, limit };
    localUsage.set(key, used + 1);
    return { allowed: true, remaining: limit - used - 1 };
  }

  const { createClient } = await import("../supabase/server");
  const client = await createClient();
  const { data, error } = await client.rpc("consume_ai_quota", { p_limit: limit });
  if (error) {
    if (error.code && MISSING_RPC_CODES.has(error.code)) {
      console.warn("AI quota RPC is missing; apply migration 202612060001_ai_daily_quota.sql");
      return { allowed: true, remaining: limit };
    }
    throw new AiQuotaUnavailableError(`AI quota check failed: ${error.code ?? "unknown"}`);
  }
  if (typeof data !== "number") throw new AiQuotaUnavailableError("AI quota check returned invalid data");
  return data < 0 ? { allowed: false, limit } : { allowed: true, remaining: data };
}
