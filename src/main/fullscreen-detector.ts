import {
  spawn,
  type ChildProcessWithoutNullStreams,
  type SpawnOptionsWithoutStdio,
} from "node:child_process";

export interface Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ForegroundWindowSample {
  windowBounds: Rectangle;
  monitorBounds: Rectangle;
  workArea: Rectangle;
  isPrimaryMonitor: boolean;
  isOwnWindow: boolean;
  visible: boolean;
  minimized: boolean;
  maximized?: boolean;
}

export type ForegroundWindowKind = "FULLSCREEN" | "MAXIMIZED" | "WINDOWED" | "IGNORED";

export const FULLSCREEN_DETECTION_CONFIG = {
  pollIntervalMs: 750,
  geometryTolerancePx: 8,
  confirmationSamples: 2,
} as const;

export const FULLSCREEN_RECOVERY_CONFIG = {
  retryDelaysMs: [1_000, 2_000, 4_000, 8_000, 15_000, 30_000] as readonly number[],
  degradedAfterMs: 10_000,
} as const;

export type FullscreenDetectorState = "STOPPED" | "HEALTHY" | "RECOVERING" | "DEGRADED";

export type FullscreenHelperSpawner = (
  command: string,
  args: readonly string[],
  options: SpawnOptionsWithoutStdio,
) => ChildProcessWithoutNullStreams;

export function classifyForegroundWindow(
  sample: ForegroundWindowSample,
  tolerance = FULLSCREEN_DETECTION_CONFIG.geometryTolerancePx,
): ForegroundWindowKind {
  if (sample.isOwnWindow
    || !sample.isPrimaryMonitor
    || !sample.visible
    || sample.minimized) return "IGNORED";
  const matchesMonitor = sameRectangle(sample.windowBounds, sample.monitorBounds, tolerance);
  const matchesWorkArea = sameRectangle(sample.windowBounds, sample.workArea, tolerance);
  if (matchesWorkArea && (!matchesMonitor || sample.maximized === true)) return "MAXIMIZED";
  if (matchesMonitor) return "FULLSCREEN";
  return "WINDOWED";
}

export class FullscreenDndDebouncer {
  readonly #confirmationSamples: number;
  #current: boolean | null = null;
  #candidate: boolean | null = null;
  #candidateSamples = 0;

  constructor(confirmationSamples = FULLSCREEN_DETECTION_CONFIG.confirmationSamples) {
    if (!Number.isInteger(confirmationSamples) || confirmationSamples < 1) {
      throw new Error("Fullscreen confirmationSamples must be a positive integer");
    }
    this.#confirmationSamples = confirmationSamples;
  }

  update(fullscreen: boolean): boolean | null {
    if (this.#current !== null && fullscreen === this.#current) {
      this.#candidate = null;
      this.#candidateSamples = 0;
      return null;
    }
    if (this.#candidate !== fullscreen) {
      this.#candidate = fullscreen;
      this.#candidateSamples = 1;
    } else {
      this.#candidateSamples += 1;
    }
    if (this.#candidateSamples < this.#confirmationSamples) return null;
    this.#current = fullscreen;
    this.#candidate = null;
    this.#candidateSamples = 0;
    return this.#current;
  }
}

export interface WindowsFullscreenDetectorOptions {
  ownProcessId?: number;
  platform?: NodeJS.Platform;
  spawnHelper?: FullscreenHelperSpawner;
  retryDelaysMs?: readonly number[];
  degradedAfterMs?: number;
  onChange(fullscreen: boolean): void;
  onError?(error: Error): void;
  onStateChange?(state: FullscreenDetectorState): void;
  onDegraded?(): void;
  onHelperStarted?(pid: number | undefined): void;
}

interface ActiveFullscreenHelper {
  child: ChildProcessWithoutNullStreams;
  generation: number;
  stdoutBuffer: string;
  onStdout(chunk: string): void;
  onError(error: Error): void;
  onExit(code: number | null, signal: NodeJS.Signals | null): void;
}

export class WindowsFullscreenDetector {
  readonly #options: WindowsFullscreenDetectorOptions;
  #debouncer = new FullscreenDndDebouncer();
  #helper: ActiveFullscreenHelper | undefined;
  #state: FullscreenDetectorState = "STOPPED";
  #running = false;
  #generation = 0;
  #consecutiveFailures = 0;
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #degradedTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: WindowsFullscreenDetectorOptions) {
    this.#options = options;
  }

  get state(): FullscreenDetectorState {
    return this.#state;
  }

  get helperProcessId(): number | undefined {
    return this.#helper?.child.pid;
  }

  start(): void {
    if (this.#running) return;
    this.#running = true;
    this.#consecutiveFailures = 0;
    if ((this.#options.platform ?? process.platform) !== "win32") {
      this.#transition("HEALTHY");
      this.#options.onChange(false);
      return;
    }
    this.#transition("RECOVERING");
    this.#armDegradedTimer();
    this.#launchHelper();
  }

  stop(): void {
    if (!this.#running && this.#state === "STOPPED") return;
    this.#running = false;
    this.#generation += 1;
    this.#consecutiveFailures = 0;
    this.#clearRetryTimer();
    this.#clearDegradedTimer();
    const active = this.#helper;
    this.#helper = undefined;
    if (active) {
      this.#detach(active);
      if (!active.child.killed) active.child.kill();
    }
    this.#transition("STOPPED");
  }

  #launchHelper(): void {
    if (!this.#running || this.#helper) return;
    const generation = ++this.#generation;
    const script = fullscreenProbeScript(
      this.#options.ownProcessId ?? process.pid,
      FULLSCREEN_DETECTION_CONFIG.pollIntervalMs,
    );
    let child: ChildProcessWithoutNullStreams;
    try {
      child = (this.#options.spawnHelper ?? spawn)("powershell.exe", [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ], { windowsHide: true });
    } catch (error) {
      this.#handleLaunchFailure(error instanceof Error ? error : new Error(String(error)), generation);
      return;
    }
    const active: ActiveFullscreenHelper = {
      child,
      generation,
      stdoutBuffer: "",
      onStdout: (chunk) => this.#consume(active, chunk),
      onError: (error) => this.#handleFault(active, error, true),
      onExit: (code, signal) => this.#handleFault(active, new Error(
        `Fullscreen detector exited unexpectedly with code ${code}${signal ? ` (${signal})` : ""}`,
      ), false),
    };
    this.#helper = active;
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", active.onStdout);
    child.stderr.resume();
    child.on("error", active.onError);
    child.on("exit", active.onExit);
    this.#options.onHelperStarted?.(child.pid);
  }

  #consume(active: ActiveFullscreenHelper, chunk: string): void {
    if (!this.#isCurrent(active)) return;
    active.stdoutBuffer += chunk;
    const lines = active.stdoutBuffer.split(/\r?\n/);
    active.stdoutBuffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const sample = parseForegroundWindowSample(JSON.parse(line));
        const kind = classifyForegroundWindow(sample);
        this.#markHealthy();
        const changed = this.#debouncer.update(kind === "FULLSCREEN");
        if (changed !== null) this.#options.onChange(changed);
      } catch (error) {
        this.#handleFault(
          active,
          error instanceof Error ? error : new Error(String(error)),
          true,
        );
        break;
      }
    }
  }

  #handleLaunchFailure(error: Error, generation: number): void {
    if (!this.#running || generation !== this.#generation) return;
    this.#recordFailure(error);
  }

  #handleFault(active: ActiveFullscreenHelper, error: Error, kill: boolean): void {
    if (!this.#isCurrent(active)) return;
    this.#helper = undefined;
    this.#detach(active);
    if (kill && !active.child.killed) active.child.kill();
    this.#generation += 1;
    this.#debouncer = new FullscreenDndDebouncer();
    this.#recordFailure(error);
  }

  #recordFailure(error: Error): void {
    if (!this.#running) return;
    if (this.#state !== "DEGRADED") this.#transition("RECOVERING");
    this.#armDegradedTimer();
    this.#consecutiveFailures += 1;
    this.#options.onError?.(error);
    this.#scheduleRetry();
  }

  #scheduleRetry(): void {
    if (!this.#running || this.#retryTimer) return;
    const delays = this.#options.retryDelaysMs ?? FULLSCREEN_RECOVERY_CONFIG.retryDelaysMs;
    const fallbackDelay = delays.at(-1) ?? FULLSCREEN_RECOVERY_CONFIG.retryDelaysMs.at(-1)!;
    const delay = delays[Math.min(this.#consecutiveFailures - 1, delays.length - 1)]
      ?? fallbackDelay;
    this.#retryTimer = setTimeout(() => {
      this.#retryTimer = undefined;
      this.#launchHelper();
    }, delay);
  }

  #armDegradedTimer(): void {
    if (!this.#running || this.#degradedTimer) return;
    this.#degradedTimer = setTimeout(() => {
      this.#degradedTimer = undefined;
      if (!this.#running || this.#state === "HEALTHY") return;
      this.#transition("DEGRADED");
      this.#options.onDegraded?.();
    }, this.#options.degradedAfterMs ?? FULLSCREEN_RECOVERY_CONFIG.degradedAfterMs);
  }

  #markHealthy(): void {
    if (!this.#running) return;
    this.#consecutiveFailures = 0;
    this.#clearDegradedTimer();
    this.#transition("HEALTHY");
  }

  #isCurrent(active: ActiveFullscreenHelper): boolean {
    return this.#running
      && this.#helper === active
      && active.generation === this.#generation;
  }

  #detach(active: ActiveFullscreenHelper): void {
    active.child.stdout.removeListener("data", active.onStdout);
    active.child.removeListener("error", active.onError);
    active.child.removeListener("exit", active.onExit);
    active.stdoutBuffer = "";
  }

  #clearRetryTimer(): void {
    if (!this.#retryTimer) return;
    clearTimeout(this.#retryTimer);
    this.#retryTimer = undefined;
  }

  #clearDegradedTimer(): void {
    if (!this.#degradedTimer) return;
    clearTimeout(this.#degradedTimer);
    this.#degradedTimer = undefined;
  }

  #transition(state: FullscreenDetectorState): void {
    if (this.#state === state) return;
    this.#state = state;
    this.#options.onStateChange?.(state);
  }
}

function parseForegroundWindowSample(value: unknown): ForegroundWindowSample {
  if (!isRecord(value)
    || !isRectangle(value.windowBounds)
    || !isRectangle(value.monitorBounds)
    || !isRectangle(value.workArea)
    || typeof value.isPrimaryMonitor !== "boolean"
    || typeof value.isOwnWindow !== "boolean"
    || typeof value.visible !== "boolean"
    || typeof value.minimized !== "boolean"
    || (value.maximized !== undefined && typeof value.maximized !== "boolean")) {
    throw new Error("Fullscreen detector emitted an invalid foreground-window sample");
  }
  return value as unknown as ForegroundWindowSample;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isRectangle(value: unknown): value is Rectangle {
  return isRecord(value)
    && Number.isFinite(value.x)
    && Number.isFinite(value.y)
    && Number.isFinite(value.width)
    && Number.isFinite(value.height);
}

function sameRectangle(a: Rectangle, b: Rectangle, tolerance: number): boolean {
  return Math.abs(a.x - b.x) <= tolerance
    && Math.abs(a.y - b.y) <= tolerance
    && Math.abs(a.x + a.width - (b.x + b.width)) <= tolerance
    && Math.abs(a.y + a.height - (b.y + b.height)) <= tolerance;
}

function fullscreenProbeScript(ownProcessId: number, pollIntervalMs: number): string {
  return String.raw`
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'Stop'
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class SpinePetForegroundWindow {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO {
    public int cbSize;
    public RECT rcMonitor;
    public RECT rcWork;
    public uint dwFlags;
  }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint flags);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr hWnd);
}
'@
function Rect-Object($rect) {
  return @{ x = $rect.Left; y = $rect.Top; width = $rect.Right - $rect.Left; height = $rect.Bottom - $rect.Top }
}
while ($true) {
  try {
    $window = [SpinePetForegroundWindow]::GetForegroundWindow()
    if ($window -ne [IntPtr]::Zero) {
      $rect = [SpinePetForegroundWindow+RECT]::new()
      $monitorInfo = [SpinePetForegroundWindow+MONITORINFO]::new()
      $monitorInfo.cbSize = [Runtime.InteropServices.Marshal]::SizeOf($monitorInfo)
      $processId = [uint32]0
      $monitor = [SpinePetForegroundWindow]::MonitorFromWindow($window, 2)
      [void][SpinePetForegroundWindow]::GetWindowThreadProcessId($window, [ref]$processId)
      if ([SpinePetForegroundWindow]::GetWindowRect($window, [ref]$rect) -and [SpinePetForegroundWindow]::GetMonitorInfo($monitor, [ref]$monitorInfo)) {
        @{
          windowBounds = Rect-Object $rect
          monitorBounds = Rect-Object $monitorInfo.rcMonitor
          workArea = Rect-Object $monitorInfo.rcWork
          isPrimaryMonitor = (($monitorInfo.dwFlags -band 1) -ne 0)
          isOwnWindow = ($processId -eq ${ownProcessId})
          visible = [SpinePetForegroundWindow]::IsWindowVisible($window)
          minimized = [SpinePetForegroundWindow]::IsIconic($window)
          maximized = [SpinePetForegroundWindow]::IsZoomed($window)
        } | ConvertTo-Json -Compress
      }
    }
  } catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
  }
  Start-Sleep -Milliseconds ${pollIntervalMs}
}`;
}
