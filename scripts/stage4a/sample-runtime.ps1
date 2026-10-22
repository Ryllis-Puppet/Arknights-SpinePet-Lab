[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [int]$RootPid,

  [Parameter(Mandatory = $true)]
  [string]$Scenario,

  [Parameter(Mandatory = $true)]
  [string]$SessionIdentity,

  [Parameter(Mandatory = $true)]
  [string]$OutputDirectory,

  [ValidateRange(1, 3600)]
  [int]$IntervalSeconds = 5,

  [ValidateRange(0, 168)]
  [double]$DurationHours = 0,

  [string]$StopFile = ""
)

$ErrorActionPreference = "Stop"
$outputPath = [System.IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Path $outputPath -Force | Out-Null

if ([string]::IsNullOrWhiteSpace($StopFile)) {
  $StopFile = Join-Path $outputPath "STOP"
}
$stopPath = [System.IO.Path]::GetFullPath($StopFile)
$processCsv = Join-Path $outputPath "process-samples.csv"
$gpuCsv = Join-Path $outputPath "gpu-counter-samples.csv"
$eventCsv = Join-Path $outputPath "events.csv"
$errorLog = Join-Path $outputPath "sampler-errors.log"
$metadataPath = Join-Path $outputPath "metadata.json"
$logicalProcessors = [Environment]::ProcessorCount
$startedAt = Get-Date
$deadline = if ($DurationHours -gt 0) { $startedAt.AddHours($DurationHours) } else { $null }
$previousCpu = @{}
$previousTimestamp = @{}

function Write-CsvRows {
  param(
    [Parameter(Mandatory = $true)]
    [AllowEmptyCollection()]
    [object[]]$Rows,
    [Parameter(Mandatory = $true)]
    [string]$Path
  )

  if ($Rows.Count -eq 0) { return }
  if (Test-Path -LiteralPath $Path) {
    $Rows | Export-Csv -LiteralPath $Path -NoTypeInformation -Encoding utf8 -Append
  } else {
    $Rows | Export-Csv -LiteralPath $Path -NoTypeInformation -Encoding utf8
  }
}

function Get-Role {
  param(
    [int]$ProcessId,
    [string]$Name,
    [string]$CommandLine
  )

  if ($ProcessId -eq $RootPid) { return "electron-main" }
  if ($Name -ieq "powershell.exe" -or $Name -ieq "pwsh.exe") { return "fullscreen-helper" }
  if ($CommandLine -match "--type=gpu-process") { return "gpu-process" }
  if ($CommandLine -match "--type=renderer") { return "renderer" }
  if ($CommandLine -match "--type=utility") { return "utility" }
  if ($Name -match "crashpad") { return "crashpad" }
  return "other-child"
}

function Get-ProcessTree {
  param([int]$TreeRootPid)

  $all = @(Get-CimInstance Win32_Process)
  $byParent = @{}
  foreach ($item in $all) {
    $parent = [int]$item.ParentProcessId
    if (-not $byParent.ContainsKey($parent)) { $byParent[$parent] = New-Object System.Collections.ArrayList }
    [void]$byParent[$parent].Add($item)
  }

  $byPid = @{}
  foreach ($item in $all) { $byPid[[int]$item.ProcessId] = $item }
  if (-not $byPid.ContainsKey($TreeRootPid)) { return @() }

  $result = New-Object System.Collections.ArrayList
  $queue = New-Object System.Collections.Queue
  $queue.Enqueue($byPid[$TreeRootPid])
  while ($queue.Count -gt 0) {
    $current = $queue.Dequeue()
    [void]$result.Add($current)
    $pidValue = [int]$current.ProcessId
    if ($byParent.ContainsKey($pidValue)) {
      foreach ($child in $byParent[$pidValue]) { $queue.Enqueue($child) }
    }
  }
  return @($result)
}

function Get-GpuSamples {
  param(
    [datetime]$Timestamp,
    [hashtable]$TargetPids
  )

  $rows = New-Object System.Collections.ArrayList
  $aggregates = @{}
  foreach ($targetPid in @($TargetPids.Keys)) {
    $counterPaths = @(
      "\GPU Engine(pid_${targetPid}_*)\Utilization Percentage",
      "\GPU Process Memory(pid_${targetPid}_*)\Dedicated Usage",
      "\GPU Process Memory(pid_${targetPid}_*)\Shared Usage"
    )

    try {
      $samples = (Get-Counter -Counter $counterPaths -MaxSamples 1 -ErrorAction Stop).CounterSamples
    } catch {
      "{0}`tGPU counter sample failed for PID {1}: {2}" -f (Get-Date -Format o), $targetPid, $_.Exception.Message |
        Add-Content -LiteralPath $errorLog -Encoding utf8
      continue
    }
    foreach ($sample in $samples) {
      if ($sample.InstanceName -notmatch "pid_(\d+)") { continue }
      $pidValue = [int]$Matches[1]
      if (-not $TargetPids.ContainsKey($pidValue)) { continue }

      $counterKind = "unknown"
      $unit = "unknown"
      if ($sample.Path -match "utilization percentage$") {
        $counterKind = "GPU Engine Utilization"
        $unit = "percent"
      } elseif ($sample.Path -match "dedicated usage$") {
        $counterKind = "GPU Process Memory Dedicated Usage"
        $unit = "bytes"
      } elseif ($sample.Path -match "shared usage$") {
        $counterKind = "GPU Process Memory Shared Usage"
        $unit = "bytes"
      }

      [void]$rows.Add([pscustomobject][ordered]@{
        Timestamp = $Timestamp.ToString("o")
        Scenario = $Scenario
        SessionIdentity = $SessionIdentity
        PID = $pidValue
        Counter = $counterKind
        RawCounterPath = $sample.Path
        InstanceName = $sample.InstanceName
        CookedValue = [double]$sample.CookedValue
        Unit = $unit
        Attribution = "Windows counter instance PID"
      })

      if (-not $aggregates.ContainsKey($pidValue)) {
        $aggregates[$pidValue] = [ordered]@{
          EngineMax = 0.0
          EngineSum = 0.0
          Dedicated = 0.0
          Shared = 0.0
        }
      }
      $aggregate = $aggregates[$pidValue]
      if ($counterKind -eq "GPU Engine Utilization") {
        $aggregate.EngineMax = [math]::Max([double]$aggregate.EngineMax, [double]$sample.CookedValue)
        $aggregate.EngineSum += [double]$sample.CookedValue
      } elseif ($counterKind -eq "GPU Process Memory Dedicated Usage") {
        $aggregate.Dedicated += [double]$sample.CookedValue
      } elseif ($counterKind -eq "GPU Process Memory Shared Usage") {
        $aggregate.Shared += [double]$sample.CookedValue
      }
    }
  }

  return [pscustomobject]@{
    Rows = @($rows)
    Aggregates = $aggregates
  }
}

$metadata = [ordered]@{
  schemaVersion = 1
  startedAt = $startedAt.ToString("o")
  rootPid = $RootPid
  scenario = $Scenario
  sessionIdentity = $SessionIdentity
  intervalSeconds = $IntervalSeconds
  durationHours = $DurationHours
  stopFile = $stopPath
  logicalProcessors = $logicalProcessors
  processMetrics = @(
    @{ name = "CPU total"; source = "System.Diagnostics.Process.TotalProcessorTime"; unit = "seconds" },
    @{ name = "CPU normalized"; source = "delta TotalProcessorTime / wall time / logical processors"; unit = "percent of machine" },
    @{ name = "CPU all cores"; source = "delta TotalProcessorTime / wall time"; unit = "percent; may exceed 100" },
    @{ name = "Private Bytes"; source = "System.Diagnostics.Process.PrivateMemorySize64"; unit = "bytes" },
    @{ name = "Working Set"; source = "System.Diagnostics.Process.WorkingSet64"; unit = "bytes" },
    @{ name = "Handle Count"; source = "System.Diagnostics.Process.HandleCount"; unit = "count" },
    @{ name = "Thread Count"; source = "System.Diagnostics.Process.Threads.Count"; unit = "count" }
  )
  gpuMetrics = @(
    @{ counter = "\GPU Engine(*)\Utilization Percentage"; unit = "percent of the named physical GPU engine scheduling interval"; aggregation = "raw instances retained; per-PID max and sum are convenience fields; neither is whole-card utilization" },
    @{ counter = "\GPU Process Memory(*)\Dedicated Usage"; unit = "bytes"; aggregation = "sum across returned adapter/LUID instances" },
    @{ counter = "\GPU Process Memory(*)\Shared Usage"; unit = "bytes"; aggregation = "sum across returned adapter/LUID instances" }
  )
  limitations = @(
    "GPU counter PID attribution is accepted only when the Windows instance name contains pid_<PID>.",
    "GPU counters are queried with PID-targeted wildcard paths for the active Electron GPU Process only; this avoids enumerating unrelated system instances.",
    "GpuEngineMaxPercent is the largest single named engine instance for the PID, not whole-card utilization.",
    "GpuEngineSumPercent can exceed 100 when several engines are active and is not whole-card utilization; preserve raw rows for interpretation.",
    "WorkingSetBytes is total working set, not Working Set - Private; PrivateBytes is recorded separately.",
    "A missing GPU row means unavailable or zero/uninstantiated counter data, not an invented zero."
  )
}
$metadata | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $metadataPath -Encoding utf8

Write-CsvRows -Path $eventCsv -Rows @([pscustomobject][ordered]@{
  Timestamp = $startedAt.ToString("o")
  Scenario = $Scenario
  SessionIdentity = $SessionIdentity
  Event = "sampler-start"
  Detail = "rootPid=$RootPid interval=${IntervalSeconds}s durationHours=$DurationHours"
})

try {
  while ($true) {
    $sampleStarted = Get-Date
    if (Test-Path -LiteralPath $stopPath) { break }
    if ($null -ne $deadline -and $sampleStarted -ge $deadline) { break }

    $tree = @(Get-ProcessTree -TreeRootPid $RootPid)
    if ($tree.Count -eq 0) {
      "{0}`tRoot PID {1} no longer exists; sampler stopped." -f $sampleStarted.ToString("o"), $RootPid |
        Add-Content -LiteralPath $errorLog -Encoding utf8
      break
    }

    $gpuTargetPids = @{}
    foreach ($item in $tree) {
      if ($item.CommandLine -match "--type=gpu-process") {
        $gpuTargetPids[[int]$item.ProcessId] = $true
      }
    }
    $gpu = Get-GpuSamples -Timestamp $sampleStarted -TargetPids $gpuTargetPids
    Write-CsvRows -Path $gpuCsv -Rows $gpu.Rows

    $rows = New-Object System.Collections.ArrayList
    foreach ($item in $tree) {
      $pidValue = [int]$item.ProcessId
      try {
        $process = Get-Process -Id $pidValue -ErrorAction Stop
        $cpuTotal = [double]$process.TotalProcessorTime.TotalSeconds
        $cpuMachine = $null
        $cpuAllCores = $null
        if ($previousCpu.ContainsKey($pidValue) -and $previousTimestamp.ContainsKey($pidValue)) {
          $elapsed = ($sampleStarted - $previousTimestamp[$pidValue]).TotalSeconds
          if ($elapsed -gt 0) {
            $cpuDelta = [math]::Max(0.0, $cpuTotal - [double]$previousCpu[$pidValue])
            $cpuAllCores = ($cpuDelta / $elapsed) * 100.0
            $cpuMachine = $cpuAllCores / $logicalProcessors
          }
        }
        $previousCpu[$pidValue] = $cpuTotal
        $previousTimestamp[$pidValue] = $sampleStarted

        $gpuAggregate = if ($gpu.Aggregates.ContainsKey($pidValue)) { $gpu.Aggregates[$pidValue] } else { $null }
        [void]$rows.Add([pscustomobject][ordered]@{
          Timestamp = $sampleStarted.ToString("o")
          Scenario = $Scenario
          SessionIdentity = $SessionIdentity
          RootPID = $RootPid
          PID = $pidValue
          ParentPID = [int]$item.ParentProcessId
          ProcessName = $item.Name
          Role = Get-Role -ProcessId $pidValue -Name $item.Name -CommandLine $item.CommandLine
          ProcessCreationTime = $process.StartTime.ToString("o")
          WindowsSessionId = $process.SessionId
          ElectronProcessCount = @($tree | Where-Object Name -eq "electron.exe").Count
          TreeProcessCount = $tree.Count
          CpuTotalSeconds = $cpuTotal
          CpuPercentMachine = $cpuMachine
          CpuPercentAllCores = $cpuAllCores
          PrivateBytes = [int64]$process.PrivateMemorySize64
          WorkingSetBytes = [int64]$process.WorkingSet64
          HandleCount = [int]$process.HandleCount
          ThreadCount = [int]$process.Threads.Count
          GpuEngineMaxPercent = if ($null -ne $gpuAggregate) { [double]$gpuAggregate.EngineMax } else { $null }
          GpuEngineSumPercent = if ($null -ne $gpuAggregate) { [double]$gpuAggregate.EngineSum } else { $null }
          GpuDedicatedBytes = if ($null -ne $gpuAggregate) { [double]$gpuAggregate.Dedicated } else { $null }
          GpuSharedBytes = if ($null -ne $gpuAggregate) { [double]$gpuAggregate.Shared } else { $null }
          CommandLine = $item.CommandLine
        })
      } catch {
        "{0}`tPID {1} disappeared during sample: {2}" -f $sampleStarted.ToString("o"), $pidValue, $_.Exception.Message |
          Add-Content -LiteralPath $errorLog -Encoding utf8
      }
    }
    Write-CsvRows -Path $processCsv -Rows @($rows)

    $elapsedThisSample = ((Get-Date) - $sampleStarted).TotalSeconds
    $remainingDelay = [math]::Max(0.0, $IntervalSeconds - $elapsedThisSample)
    if ($remainingDelay -gt 0) {
      Start-Sleep -Milliseconds ([int]($remainingDelay * 1000))
    }
  }
} finally {
  $endedAt = Get-Date
  Write-CsvRows -Path $eventCsv -Rows @([pscustomobject][ordered]@{
    Timestamp = $endedAt.ToString("o")
    Scenario = $Scenario
    SessionIdentity = $SessionIdentity
    Event = "sampler-stop"
    Detail = "elapsedSeconds=$([math]::Round(($endedAt - $startedAt).TotalSeconds, 3)) stopFilePresent=$(Test-Path -LiteralPath $stopPath)"
  })
}
