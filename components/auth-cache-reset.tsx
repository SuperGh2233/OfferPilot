"use client";

import { useEffect } from "react";

import { clearCloudTrainingCache } from "@/lib/supabase/use-cloud-training";

/** Sign-out and expired sessions both land on /login; drop the previous account's data there. */
export function AuthCacheReset() {
  useEffect(clearCloudTrainingCache, []);
  return null;
}
