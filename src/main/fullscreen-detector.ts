import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";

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
  onChange(fullscreen: boolean): void;
  onError?(error: Error): void;
}

export class WindowsFullscreenDetector {
  readonly #options: WindowsFullscreenDetectorOptions;
  readonly #debouncer = new FullscreenDndDebouncer();
  #helper: ChildProcessWithoutNullStreams | undefined;
  #stdoutBuffer = "";
  #stopping = false;

  constructor(options: WindowsFullscreenDetectorOptions) {
    this.#options = options;
  }

  start(): void {
    if (this.#helper) return;
    if (process.platform !== "win32") {
      this.#options.onChange(false);
      return;
    }
    this.#stopping = false;
    const script = fullscreenProbeScript(
      this.#options.ownProcessId ?? process.pid,
      FULLSCREEN_DETECTION_CONFIG.pollIntervalMs,
    );
    this.#helper = spawn("powershell.exe", [
      "-NoLogo",
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-EncodedCommand",
      Buffer.from(script, "utf16le").toString("base64"),
    ], { windowsHide: true });
    this.#helper.stdout.setEncoding("utf8");
    this.#helper.stdout.on("data", (chunk: string) => this.#consume(chunk));
    this.#helper.stderr.resume();
    this.#helper.on("error", (error) => this.#options.onError?.(error));
    this.#helper.on("exit", (code, signal) => {
      this.#helper = undefined;
      if (!this.#stopping) {
        this.#options.onError?.(new Error(
          `Fullscreen detector exited unexpectedly with code ${code}${signal ? ` (${signal})` : ""}`,
        ));
      }
    });
  }

  stop(): void {
    const helper = this.#helper;
    this.#stopping = true;
    this.#helper = undefined;
    this.#stdoutBuffer = "";
    if (helper && !helper.killed) helper.kill();
  }

  #consume(chunk: string): void {
    if (this.#stopping) return;
    this.#stdoutBuffer += chunk;
    const lines = this.#stdoutBuffer.split(/\r?\n/);
    this.#stdoutBuffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const sample = JSON.parse(line) as ForegroundWindowSample;
        const kind = classifyForegroundWindow(sample);
        const changed = this.#debouncer.update(kind === "FULLSCREEN");
        if (changed !== null) this.#options.onChange(changed);
      } catch (error) {
        this.#options.onError?.(error instanceof Error ? error : new Error(String(error)));
      }
    }
  }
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
