<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## OfferPilot development workflow

Read `PLAN.md` (small: current state, next steps, unverified items) before changing code, and keep it current by rewriting it in place when a task completes, direction changes, or something stays unverified. It is not a change log; history lives in git and `CHANGELOG.md`, and the full old log is `docs/archive/PLAN-log-20261210.md` (do not read by default). Confirmed product/algorithm decisions: `docs/architecture/ADR-20261210-confirmed-decisions.md` — read it before touching mastery, review intervals, recall scoring, the planner, backlog/catch-up or daily reset.

A task is complete only after its acceptance criteria and `npm run quality` (same checks as CI) pass. Node must be `>=22.13.0`; if PATH resolves to Node 20, use the installed portable Node 24. Local checks do not authorize or verify push, deployment, migrations, remote Seed or real-account acceptance. Never present unverified work as verified, and never present an old release's acceptance as the current one.

## Git push

- "Push" means integrating the authorized changes into `main` and pushing `origin/main`; pushing only a branch does not complete it, and do not ask again for merge permission. If a required check blocks it, name the missing evidence and leave the push incomplete rather than substituting a branch push.
- Tag each `main` update `release-YYYYMMDD.N` (Asia/Shanghai date) as an annotated tag, push it explicitly, record the change in `CHANGELOG.md`, and report commit, tag and observed deployment status (unverified deployment stays labeled unverified). Never force-push `main` or overwrite a tag.
- Procedure: `docs/operations/RUN-20261009-git-updates.md`.

## Constraints that code cannot show

- Interview follow-up answers and AI summaries are in-memory presentation data. They must never write task completion, Attempt, Mastery, effective coverage or review dates; AI failure must leave the deterministic interview fully usable. Do not persist Interview Sessions or deploy `/interview` without a separate storage/release decision.
- Plan pause: never auto-create or backfill a paused date; debt from earlier active dates stays actionable, but completing it during a pause must not count the paused day as an active training day or fake the original date's check-in; reviews that only became due after the pause boundary stay deferred.
- Dashboard catch-up (missed days, cumulative new-learning gap) is derived from the plan calendar and kept separate from exact-timestamp overdue reviews and already-generated leftover tasks.
- Do not reintroduce microphone APIs, audio upload, ASR routes or speech services (removed at the user's request 2026-10-08). Recall and Interview are plain text.
- Server-side Supabase clients already retry transient `408/429/502/503/504`; do not add route-level retry loops. AI calls already have timeouts, structured-output validation, server-only secrets and duplicate-click guards: preserve them. API keys must never use a `NEXT_PUBLIC_` prefix.
- Knowledge answers: only questions with a UUID entry in `data/knowledge/answer_review_patches.json` count as reviewed; never label the whole 904-question catalog clean, and never rewrite technical facts or key points with broad regexes. Patches apply through shared `lib/knowledge/content-cleaning.mjs` in both `lib/knowledge/catalog.ts` and `scripts/seed.mjs`.
- The product is a personal tracker, not tamper-proof: client-submitted AI analysis can affect mastery and RLS lets users edit their own rows. Rankings, certification or anti-cheat claims need a separate trusted-scoring decision.
- Persisted write paths return `{ mutation }` merged into the client snapshot (`lib/supabase/training-mutation.ts`); do not reload full snapshots there, and do not add history pagination before real-user regression.
- Past Attempts are immutable; scheduler changes require replaying real history first.
