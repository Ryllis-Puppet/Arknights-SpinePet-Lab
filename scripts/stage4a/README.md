# Stage 4A Windows runtime sampler

These scripts are measurement-only tools. They do not import into or modify the
SpinePet production entry point.

## Start a sample

Start the real production application separately with the required command,
wait for its final build step and renderer warm-up to finish, then identify the
Electron main PID and run:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/stage4a/sample-runtime.ps1 `
  -RootPid <electron-main-pid> `
  -Scenario visible-idle-v21 `
  -SessionIdentity '阿米娅(医疗)/寰宇独奏/基建;scheduler=v2.1;scale=100%' `
  -OutputDirectory artifacts/stage4a-<timestamp>/visible-idle-v21 `
  -IntervalSeconds 5 `
  -DurationHours 4
```

The sampler appends each interval immediately to `process-samples.csv` and
`gpu-counter-samples.csv`. Already written data survives Ctrl+C or an abnormal
exit. It follows the Electron main process tree and identifies renderer, GPU,
utility, crashpad and fullscreen-helper roles from process names and command
lines. PID and process creation time are both recorded, so reused PIDs are not
treated as one lifecycle.

## Add scenario markers

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/stage4a/mark-event.ps1 `
  -OutputDirectory artifacts/stage4a-<timestamp>/special-scale-drag `
  -Scenario special-scale-drag `
  -SessionIdentity '阿米娅(医疗)/寰宇独奏/基建;scheduler=v2.1' `
  -Event special-start `
  -Detail 'production Special began; normal 600x650'
```

Use markers for warm-up end, hide/show, switch requested/committed, Special
start/end, scale begin/end, drag begin/end, fullscreen enter/exit, and final
settling windows.

## Stop safely

Press Ctrl+C in the sampler console, or create the sampler's `STOP` file:

```powershell
New-Item artifacts/stage4a-<timestamp>/visible-idle-v21/STOP -ItemType File
```

The sampler checks this file before every interval. It never changes the Windows
power plan, application Scheduler, or any other process.

## Summarize

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/stage4a/summarize-runtime.ps1 `
  -InputCsv artifacts/stage4a-<timestamp>/visible-idle-v21/process-samples.csv `
  -OutputCsv artifacts/stage4a-<timestamp>/visible-idle-v21/summary.csv
```

GPU attribution is reported only for Windows counter instances containing the
target PID. Missing data stays blank. `GpuEngineSumPercent` can exceed 100 when
multiple engines are active; raw per-engine rows remain the source of truth.

The runtime sampler queries PID-targeted wildcard paths for the active Electron
GPU Process only. `GpuEngineMaxPercent` is the maximum utilization of one named
physical engine for that PID at a timestamp. It is not whole-card utilization.

## Stage 4A.1 GPU attribution helpers

Map the LUID embedded in Windows GPU counter instance names to the DXGI adapter:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/stage4a/resolve-gpu-adapters.ps1 `
  -OutputCsv artifacts/stage4a1-gpu-investigation/gpu-adapter-luid-map.csv
```

Capture a system-wide, no-pet GPU baseline without attributing another process
to Electron:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/stage4a/sample-system-gpu.ps1 `
  -Scenario no-pet-system-baseline `
  -OutputDirectory artifacts/stage4a1-gpu-investigation/no-pet-system-baseline `
  -IntervalSeconds 5 -DurationSeconds 600 -WriteThresholdPercent 0.01
```

`probe-process-gpu.ps1` is a short, red-capable diagnostic loop. It exits 2 when
the target PID's maximum single named-engine mean meets the supplied threshold.
This metric intentionally does **not** claim whole-card utilization.

`sample-system-gpu.ps1` uses the CIM formatted GPU provider and stores integer
percentages, including zeros. `sample-runtime.ps1` uses `Get-Counter` cooked
values and preserves decimals. Do not merge the two providers into one numeric
series without explicitly accounting for the different source and precision.

## Long-run recovery

The sampler appends rows on every interval, so a power loss, console close, or
application crash leaves all completed intervals readable. Re-running the
sampler against the same output directory appends more CSV rows, but it creates
a new sampler-start event and overwrites `metadata.json`; treat separate runs as
separate segments and use their event timestamps when analyzing them.

For a clean continuation, prefer a new output directory with a `-resume-N`
suffix and the same scenario/session identity. Stop the original sampler first
with its `STOP` file. Never run two samplers against the same CSV directory.

For any active long run, create `STOP` in that run's output directory. For
example:

```powershell
New-Item artifacts/stage4a-<timestamp>/<scenario>/STOP -ItemType File
```

This stops only the sampler. Exit the production pet separately through its
real Tray command after the run, then verify the recorded Main, Renderer, GPU,
utility, and helper PIDs have all exited.

The Stage 4A.1 four-hour run completed by duration rather than a `STOP` file.
Its raw files are indexed in `docs/TECH_DEBT_STAGE4A_DATA_INDEX.md`; they are
historical evidence, not an output directory to resume or append to.
