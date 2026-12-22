import { NextResponse } from "next/server";

import type { DemoProfile } from "@/lib/profile/demo-store";

import { trainingBackend, type TrainingBackend } from "../_backend";
import { requestObject, trainingError, unauthorized } from "../_shared";

type ProfileUpdate = (backend: TrainingBackend, body: Record<string, unknown>) => Promise<unknown>;

/** Applies a profile change and returns it together with the refreshed snapshot. */
function profileHandler(update: ProfileUpdate) {
  return async (request: Request) => {
    try {
      const backend = await trainingBackend();
      if (!backend) return unauthorized();
      const profile = await update(backend, await requestObject(request));
      return NextResponse.json({ profile, snapshot: await backend.loadSnapshot() });
    } catch (error) {
      return trainingError(error);
    }
  };
}

export const PATCH = profileHandler((backend, body) => {
  if (typeof body.paused !== "boolean") throw new RangeError("paused 必须为布尔值。");
  return backend.setPlanPaused(body.paused);
});

export const PUT = profileHandler((backend, body) => backend.updateProfile(body as DemoProfile));
