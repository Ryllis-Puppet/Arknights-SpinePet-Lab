# Technical Debt Convergence v2 — Stage 4B Report

Date: 2026-10-24 (Asia/Shanghai)

## 1. Scope and baseline

- Branch: `codex/technical-debt-stage3`
- Starting commit: `7be60fef5dab91395bacfce79d633aa03d498375`
- Stage 4B interaction fix commit: `a0c7401`
- Sit loop semantics fix commit: `b4b614fa1930c0dd5d0dd10b8f761eded0fe60cb`
- Stage 3 annotated tag: `debt-convergence-v2-stage3`
- Tag target: `6a901632a25aeb99d5b7b9a3242ff18475150354`
- Starting working tree: clean
- Scheduler default: `legacy`; `SPINEPET_SCHEDULER=v2.1` remains opt-in

P2-2 and P2-3 made no Scheduler timing/probability/speed/distance changes, no Home Anchor
semantic changes, and no PixiJS/Spine rendering changes. A later product-directed Sit
correction made the original Sit animation loop and kept exit timing Scheduler-owned for
both legacy and v2.1; that work is isolated in `b4b614f` and is not changed by this closeout.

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

### 2.3 Sit loop semantics

The product owner superseded the earlier one-shot/hold proposal. Commit `b4b614f` makes the
original Sit animation loop, keeps legacy Sit for at least 10 seconds, preserves the v2.1
30–60 second rest decision, and prevents Sleep before 300 seconds of continuous user
inactivity. Loop completion does not create repeated rest decisions or reset inactivity.
Production visual acceptance confirmed a natural loop boundary and Scheduler-controlled exit.

## 3. Verification

### 3.1 Deterministic targeted verification

The final targeted command passed:

```text
npx vitest run --config vitest.config.ts tests/desktop-activity-area.test.ts tests/desktop-drag.test.ts tests/renderer-scale-special-transaction.test.ts
3 files passed / 57 tests passed
```

Both TypeScript projects also passed after the targeted change.

### 3.2 Full verification

The Stage 4B interaction closeout `npm run verify` passed on normal Windows permissions:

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

After the Sit correction, the full suite passed again at 35/35 files and 339/339 tests. The
final post-documentation closeout run is recorded in section 8.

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

The transparent BrowserWindow could not be safely targeted by UI automation without risking
input to an underlying application. The protection was not bypassed; the owner performed the
foreground actions and reported all five production checks PASS:

| Scenario | Result | Evidence recorded |
| --- | --- | --- |
| FREE / NEARBY | PASS | Mode switch completed; no stale pending Auto Move restarted movement |
| DND | PASS | DND behavior and valid user Drag remained correct |
| Special Drag | PASS | Drag during committed Special preserved the Special transaction |
| Role/skin switch | PASS | Real production rebuild completed; one current Renderer remained |
| Tray hide/restore | PASS | Real Tray hide and restore preserved the live Session and visible state |

The log recorded `寰宇独奏 → 默认 → 寰宇独奏`; both switch transactions committed. Final
identity was `阿米娅(医疗) / 寰宇独奏 / 基建`, with `userScale=0.75`.

Immediately before exit (`2026-10-24T14:21:57.2755210+08:00`), the owned process set was:

| Role | PID | Creation time |
| --- | ---: | --- |
| Electron Main | 43164 | 2026-10-24 13:43:05 +08:00 |
| Electron GPU Process | 80100 | 2026-10-24 13:43:06 +08:00 |
| Electron Utility | 59732 | 2026-10-24 13:43:06 +08:00 |
| Electron Utility | 75032 | 2026-10-24 13:43:12 +08:00 |
| Current Renderer | 78624 | 2026-10-24 14:17:10 +08:00 |
| Fullscreen PowerShell Helper | 88960 | 2026-10-24 13:43:07 +08:00 |
| Helper console host | 84364 | 2026-10-24 13:43:07 +08:00 |
| npm/launcher owner | 89272 | recorded launch owner |

The Renderer count was exactly one after the real rebuild. Earlier Renderers from the
replaced Session had exited; the GPU Process and App-level Helper kept their original
identities as designed.

### 3.4 Real Tray Exit lifecycle

The owner selected `退出 SpinePet` from the real Windows Tray. No Task Manager action,
terminal kill, or forced cleanup was used.

- Immediate observation at `2026-10-24T14:22:55.4926868+08:00`: every PID above, including
  Main, Renderer, GPU, utilities, Helper, console host, and launcher, had exited.
- Delayed observation at `2026-10-24T14:23:47.2162727+08:00` (T+51.7s, after the required
  30-second boundary): all recorded PIDs remained exited and repository Electron/launcher
  count was zero.
- Delayed observation at `2026-10-24T14:24:15.1439797+08:00` (T+79.7s, after the required
  60-second boundary): all recorded PIDs remained exited; repository Electron/launcher count
  and recorded-owner Helper count were zero.
- The production launcher returned exit code 0.

This is a clean single-instance Tray Exit PASS. The actual delayed timestamps are retained
rather than being represented as exact T+30s/T+60s samples.

## 4. Documentation and Scheduler status

Repository documents currently state:

| Area | Repository status | Stage 4B action |
| --- | --- | --- |
| Desktop Control v1 | Manual Acceptance Passed / Frozen | Real Tray hide/restore and single-instance Tray Exit lifecycle passed |
| Disturbance Policy v1 | Manual Acceptance Passed / Frozen | Owner-confirmed DND production integration passed |
| Behavior Scheduler v2.1 | Three-Lane Experiment | Kept opt-in; default remains `legacy` |

The owner supplied the two previously outstanding acceptance decisions. Any future promotion
of v2.1 remains a separate product decision, not a prerequisite for this debt closeout.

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
- Stage 2's real Windows sustained-helper-failure `DEGRADED` scenario remains
  `INCONCLUSIVE / NOT ACHIEVED`; it is not rewritten as PASS by this closeout.
- At Stage 4B pre-flight, the recorded Stage 4A long-run tree was unexpectedly still alive:
  Main `35828`, Renderer `37048`, GPU `47236`, utilities `54772`/`40976`, and fullscreen
  Helper `55828`. This contradicts the earlier closeout statement that those exact PIDs had
  exited. The tree was isolated from the new Stage 4B instance, terminated by its exact Main
  PID, and all descendants/launcher/helper then exited. Without a contemporaneous mapping of
  which of two visible instances received the prior Tray Exit command, this is evidence of a
  cleanup-verification/provenance problem, not sufficient evidence of a confirmed product
  resource leak or a reproducible Tray Exit defect. The new single-instance lifecycle PASS
  does not erase this history.

## 7. Remaining product decisions

There is no remaining manual acceptance blocker for Stage 4. Promotion of Scheduler v2.1
from opt-in to default, future render-submit optimization, and any larger module split remain
separate product/engineering decisions. This closeout makes none of those changes.

## 8. Closeout judgment

There is no confirmed P0/P1 blocker and no confirmed resource leak. P2-2 and P2-3 have
deterministic coverage, Sit loop semantics have automated and production visual acceptance,
and the production integration matrix plus real Tray Exit lifecycle passed. Stage 4A's
performance judgment remains B: the measured GPU cost is accepted for current RTX 4060 use,
with no evidence requiring immediate optimization and with the listed POTENTIAL /
INCONCLUSIVE observations preserved.

Final closeout `npm run verify` passed on 2026-10-24: 35/35 Vitest files and 339/339 tests,
both strict TypeScript projects, production build, runtime validation/recovery, Debug Player,
default desktop, Special, non-Amiya, and four-step Session-switch Electron/WebGL acceptance.
The 607.70 kB chunk-size warning was the only known non-failing warning.

The concentrated Technical Debt Convergence v2 program may therefore end. Annotated tag
`debt-convergence-v2-final` identifies the independent final freeze commit. No successor
stage or product feature begins here.
