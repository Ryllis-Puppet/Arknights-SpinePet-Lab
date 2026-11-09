# Character and Outfit Switching Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Reduce switch latency and avoid blank portrait frames while preserving rollback, verified resources and the approved UI.

**Architecture:** Reuse runtime diagnostics only after package hash validation; load appearance metadata directly from the authorized installed catalog. Keep a bounded cache of detached previews and decode the target portrait before publishing the changed selection.

**Tech Stack:** Electron, TypeScript, PixiJS 7 / Spine 3.8, Vitest.

**Spec:** User request: make character and outfit switching faster and smoother; preserve existing functionality and visual baseline.

## Global Constraints

- Keep package identity, path and SHA-256 checks, startup validation, cancellation, rollback and renderer resource cleanup.
- Preserve PMA texture loading, portrait centering and saved compositions.
- Use this existing worktree and retain unrelated edits; no commits requested.

## Review Focus

- Modified or reinstalled resources must not reuse stale validation or graphics.
- Rapid selections must not publish stale asynchronous results.
- GPU and decoded-image caches must have limits and release resources on exit.
- A failed target must leave the current character usable.
- Base / elite-two portrait changes must not restart the same Spine identity.

### Task 1: Remove repeated model validation from switching

- [x] Add a regression proving repeated preparation reuses runtime exercise results while changed/corrupt assets still fail verification.
- [x] Cache up to eight diagnostics keyed by fully validated manifest contents/path in InstalledCatalog; retain hash validation on every prepare.
- [x] Resolve portrait and layout metadata from the same authorized installed entries already used for operatorInfo, without runtime exercises.
- [x] Run installed catalog, appearance IPC and session rollback regressions.

### Task 2: Reuse preview graphics with bounded ownership

- [x] Add regressions for reuse, LRU eviction, stale requests, failures and final disposal.
- [x] Cache at most three detached previews / 64 MiB; keep a single canvas and freeze inactive animation ownership.
- [x] Clear cached graphics when installed catalog identities/generations change; keep outgoing preview until replacement is ready.
- [x] Repeat the real three-model measurement and validate rendered bounds.

### Task 3: Make portrait updates continuous

- [x] Deduplicate target image loading/decoding with a bounded cache; warm it during role/outfit activation.
- [x] Preserve the last image until the next is decoded; gate edit actions by the loaded identity/key.
- [x] Preserve source framing and use the existing opacity transition without adding empty-frame phases.
- [x] Run full tests, GPU alpha acceptance, build, repeated switch/rollback checks and actual Windows UI verification; record before/after results.

Final review: three cache-boundary findings resolved (durable portrait choice, same-key stale reply, same-identity generation invalidation), rechecked without blockers. Validation: 532 unit tests, 5 runtime acceptance tests, 11 real switch/recovery checks. Windows production UI verified 黍 春日宴→基础→春日宴; no runtime errors, original outfit restored. Evidence and measurements: docs/product/SWITCH_PERFORMANCE_2026-11-08.md.
