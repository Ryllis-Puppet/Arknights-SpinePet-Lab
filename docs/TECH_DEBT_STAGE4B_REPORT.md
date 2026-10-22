# Technical Debt Convergence v2 — Stage 4B Report

Date: 2026-10-23 (Asia/Shanghai)

## 1. Scope and baseline

- Branch: `codex/technical-debt-stage3`
- Starting commit: `7be60fef5dab91395bacfce79d633aa03d498375`
- Stage 3 annotated tag: `debt-convergence-v2-stage3`
- Tag target: `6a901632a25aeb99d5b7b9a3242ff18475150354`
- Starting working tree: clean
- Scheduler default: `legacy`; `SPINEPET_SCHEDULER=v2.1` remains opt-in

This stage made no Scheduler timing/probability/speed/distance changes, no Home Anchor
semantic changes, and no PixiJS/Spine rendering changes. The work is limited to two
small interaction/lifecycle debts, their deterministic tests, and this report.

## 2. CONFIRMED FIXED

### 2.1 P2-2 — stale pending Auto Move response

The renderer previously awaited `requestAutoMove()` without owning a revision for that
request. A FREE/NEARBY mode change could therefore happen while the request was pending,
after which the old response could still commit a new `MOVE`.

The fix adds a small `AutonomousMoveRequestGate`. Each request captures a generation and
may commit only if that generation is still current. Activity Area changes invalidate the
generation even while the renderer remains in Relax. Existing cancellation/lifecycle paths
also invalidate it:

- disturbance mode change, including entry into DND;
- Drag lifecycle pause;
- renderer `pagehide` / session disposal;
- accepted session-switch preparation;
- context-menu opening and state transitions.

An invalidated response cannot dispatch `MOVE`. If the renderer is still active, the normal
scheduling seam is re-entered; its existing switch/menu/Drag/placement guards decide whether
a future decision may be scheduled. Main-process Activity Area geometry and Home Anchor
ownership are unchanged.

The test was introduced with a temporary no-op generation implementation. The targeted run
failed deterministically for all four deferred-response cases with
`expected 1 to be undefined`. After the generation check was implemented, the same test
passed for Activity Area mode change, DND, Drag, and Session dispose.

### 2.2 P2-3 — stale Special Drag contract

Production did not pass the optional `enabled=false` argument to
`DesktopDragGesture.press` / `DesktopDragLifecycle.press`; only an old test used it to assert
that Special could not arm Drag. The unused argument and contradictory assertion were
removed.

The replacement tests enforce the frozen behavior:

- a below-threshold click during Special resolves to `IGNORE` and does not start Interact;
- a threshold-crossing gesture during Special starts and ends Drag;
- when Special animation completion arrives first, window restore waits for Drag End;
- when Drag End arrives first, completion restores immediately and in the correct order.

No production interaction policy was changed.

## 3. Verification

### 3.1 Deterministic targeted verification

The final targeted command passed:

```text
npx vitest run --config vitest.config.ts tests/desktop-activity-area.test.ts tests/desktop-drag.test.ts tests/renderer-scale-special-transaction.test.ts
3 files passed / 57 tests passed
```

Both TypeScript projects also passed after the targeted change.

### 3.2 Full verification

`npm run verify` passed on normal Windows permissions:

- Vitest: 35/35 files, 334/334 tests;
- strict main and renderer TypeScript checks;
- production Vite build;
- runtime package validation and recovery;
- Debug Player WebGL acceptance;
- default desktop acceptance;
- Special desktop acceptance, including Special Drag and 10 stable window cycles;
- non-Amiya desktop acceptance;
- model-switch acceptance across Amiya, Virtuosa, Texas the Omertosa, and Amiya's
  `寰宇独奏` skin.

The existing 607.70 kB chunk warning remains a non-failing known item.

### 3.3 Real production entry

The final build was launched through:

```text
npm run spinepet -- desktop "阿米娅(医疗)" --skin "寰宇独奏" --model "基建"
```

The real entry loaded Spine 3.8.99, the seven-animation `寰宇独奏` package, the stable
ModelIdentity, App-level Tray, and the complete production context menu without a runtime
error during the observation window. No Scheduler environment override was supplied, so the
documented/code default remained `legacy`.

Mouse-driven Drag, Activity Area, DND, and role switching were not marked as automatic GUI
PASS. The transparent BrowserWindow safety check rejected input that would land on the
underlying Chrome window, and the controller subsequently detected live user input. The test
did not bypass that protection or take over the user's foreground application. These four
checks remain the minimum manual acceptance listed in section 7.

All Stage 4B production and acceptance processes were stopped after verification. A final
process query found no repository Electron Main/Renderer/GPU process, Node launcher,
fullscreen PowerShell Helper, or Stage 4A sampler.

## 4. Documentation and Scheduler status

Repository documents currently state:

| Area | Repository status | Stage 4B action |
| --- | --- | --- |
| Desktop Control v1 | Awaiting Manual Acceptance | Kept unchanged; no acceptance inferred |
| Disturbance Policy v1 | Awaiting Manual Acceptance | Kept unchanged; no acceptance inferred |
| Behavior Scheduler v2.1 | Three-Lane Experiment | Kept opt-in; default remains `legacy` |

The project owner must decide whether the two manual-acceptance items are accepted and
whether v2.1 should ever become the default. Stage 4B does not make those product decisions.

## 5. DEFERRED

No new confirmation evidence justifies touching these stable areas:

- splitting `main.ts` or `desktop-renderer.ts`;
- deduplicating Debug/Desktop Atlas loading;
- removing the old renderer entry;
- extracting production-bundle acceptance hooks;
- changing repeated build structure or the known bundle-size warning;
- adding explicit Pixi/Application/WebGL teardown while sessions still destroy the complete
  BrowserWindow/renderer;
- changing render-submit cadence or transparent composition behavior;
- migrating display-name asset cache directories.

Stage 4A's 50 production Session rebuilds and four-hour run found no monotonic Private
Bytes/Handle/Thread/GPU-memory growth. That evidence supports deferral; it does not prove
that every future reload/hot-swap design would be safe.

## 6. POTENTIAL

- The Stage 4A four-hour Working Set residency/accounting anomaly remains POTENTIAL because
  Private Bytes, handles, threads, and GPU memory did not show matching monotonic growth.
- The old Intel UHD single-engine ~30% observation remains adapter- and workload-specific.
  The same trigger was not reproduced on Intel during Stage 4A.1; current RTX 4060 cost is
  low and does not justify an unmeasured rendering change.
- Renderer teardown remains a static lifecycle risk for any future same-page reload or hot
  swap, but there is still no confirmed leak in the current whole-window Session rebuild.
- At Stage 4B pre-flight, the recorded Stage 4A long-run tree was unexpectedly still alive:
  Main `35828`, Renderer `37048`, GPU `47236`, utilities `54772`/`40976`, and fullscreen
  Helper `55828`. This contradicts the earlier closeout statement that those exact PIDs had
  exited. The tree was isolated from the new Stage 4B instance, terminated by its exact Main
  PID, and all descendants/launcher/helper then exited. Without a contemporaneous mapping of
  which of two visible instances received the prior Tray Exit command, this is evidence of a
  cleanup-verification/provenance problem, not sufficient evidence of a confirmed product
  resource leak or a reproducible Tray Exit defect.

## 7. REQUIRES PRODUCT DECISION

The owner should perform and record one short production GUI acceptance on the final commit:

1. start exactly one production instance and record its Main PID;
2. switch FREE to NEARBY while autonomous behavior is active or a move may be pending, then
   confirm no stale Move starts after the switch;
3. toggle DND and complete one valid Drag, including a Drag during Special if practical;
4. perform one real role/skin switch;
5. choose `退出 SpinePet` from the real Tray and verify that the recorded Main, Renderer, GPU,
   utility, Helper, and launcher processes all exit.

The owner must separately decide acceptance of Desktop Control v1, Disturbance Policy v1,
and any future v2.1 default promotion. Historical text is not treated as proof of those
decisions.

## 8. Closeout judgment

There is no confirmed P0/P1 blocker, no confirmed resource leak, and no evidence that the
known GPU cost requires immediate optimization. P2-2 and P2-3 are fixed with deterministic
coverage, while the remaining structural/performance items have no new blocking evidence and
remain deferred.

Therefore the automatic engineering portion of concentrated technical-debt convergence is
ready to end after the owner completes the narrow manual acceptance in section 7. Until that
acceptance is recorded—especially the single-instance Tray Exit PID check—Stage 4B remains at
manual acceptance and this report does not declare Stage 4 or the entire program Frozen.
