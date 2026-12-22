# Documentation index

## Start here

| Path | Status | Read when |
| --- | --- | --- |
| [`docs/plans/active/PLAN-20261029-personal-ai-key.md`](plans/active/PLAN-20261029-personal-ai-key.md) | active | Implementing and validating personal AI key settings. |
| [`docs/plans/active/PLAN-20261206-phase0-mobile-review.md`](plans/active/PLAN-20261206-phase0-mobile-review.md) | active | Implementing phase 0: server AI daily quota, mobile review cards, PWA install and simplified AI settings. |
| [`docs/architecture/ADR-20261210-confirmed-decisions.md`](architecture/ADR-20261210-confirmed-decisions.md) | active | Before changing mastery, review intervals, recall scoring, planner, catch-up or daily reset. |
| `docs/archive/PLAN-log-20261210.md` | archived | Frozen full history of the old PLAN.md; grep only when tracing why a change was made. |
| `README.md` | active | Setting up the Next.js application and existing Supabase/Vercel workflow. |
| `AGENTS.md` | active | Changing code or running the repository quality gates. |

## Requirements and plans

| Path | Status | Read when |
| --- | --- | --- |
| [`docs/plans/completed/PLAN-20261008-training-experience.md`](plans/completed/PLAN-20261008-training-experience.md) | completed | Reviewing local acceptance of Dashboard continuation, Knowledge search and readable code answers; production acceptance remains separate. |
| [`docs/plans/completed/PLAN-20261007-speech-stability.md`](plans/completed/PLAN-20261007-speech-stability.md) | completed | Reviewing the verified removal of built-in recording/transcription and the system dictation workflow. |
| [`docs/plans/active/PLAN-20261008-knowledge-understanding-coach.md`](plans/active/PLAN-20261008-knowledge-understanding-coach.md) | active | Implementing the on-demand explanation flow for Knowledge answers the user still does not understand. |

## Architecture and specifications

| Path | Status | Read when |
| --- | --- | --- |
| [`docs/specs/SPEC-20261029-personal-ai-key.md`](specs/SPEC-20261029-personal-ai-key.md) | active | Reviewing the personal key scope, request headers and storage boundary. |
| [`docs/architecture/ADR-20261007-asr-service-boundary.md`](architecture/ADR-20261007-asr-service-boundary.md) | legacy | Historical ASR decision, superseded on 2026-10-08 by system dictation. |
| [`docs/specs/SPEC-20261007-asr-http.md`](specs/SPEC-20261007-asr-http.md) | archived | Retired ASR HTTP contract; the transcription route and service were removed. |

## Operations

| Path | Status | Read when |
| --- | --- | --- |
| [`docs/operations/RUN-20261009-git-updates.md`](operations/RUN-20261009-git-updates.md) | active | Pushing authorized changes through main with an annotated tag, update notes and verified remote state. |
| [`docs/operations/RUN-20261007-funasr.md`](operations/RUN-20261007-funasr.md) | archived | Historical FunASR runbook; this service is no longer required or shipped. |

## Evaluations

| Path | Status | Read when |
| --- | --- | --- |
| [`docs/evals/EVAL-20261008-recall-baseline.md`](evals/EVAL-20261008-recall-baseline.md) | completed | Reviewing actual-runtime paraphrase matching evidence and the gated core-question improvement criteria. |

## Document discipline

New durable documents belong in a type directory, use a date or issue identifier, and are linked here in the same change. Keep secrets, tokens, raw audio, and production records out of documentation.
