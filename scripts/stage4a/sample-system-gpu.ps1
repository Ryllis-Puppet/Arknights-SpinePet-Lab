[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$Scenario,

  [Parameter(Mandatory = $true)]
  [string]$OutputDirectory,

  [ValidateRange(1, 3600)]
  [int]$IntervalSeconds = 5,

  [ValidateRange(1, 86400)]
  [int]$DurationSeconds = 600,

  [double]$WriteThresholdPercent = 0,

  [string]$StopFile = ""
)

$ErrorActionPreference = "Stop"
$outputPath = [System.IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Path $outputPath -Force | Out-Null

if ([string]::IsNullOrWhiteSpace($StopFile)) {
  $StopFile = Join-Path $outputPath "STOP"
}
$stopPath = [System.IO.Path]::GetFullPath($StopFile)
$rawCsv = Join-Path $outputPath "system-gpu-engine-samples.csv"
$summaryCsv = Join-Path $outputPath "system-gpu-sample-summary.csv"
$errorLog = Join-Path $outputPath "sampler-errors.log"
$metadataPath = Join-Path $outputPath "metadata.json"
$startedAt = Get-Date
$deadline = $startedAt.AddSeconds($DurationSeconds)
$counterProvider = "Win32_PerfFormattedData_GPUPerformanceCounters_GPUEngine"
$counterPath = "$counterProvider.UtilizationPercentage"

function Write-CsvRows {
  param([object[]]$Rows, [string]$Path)
  if ($Rows.Count -eq 0) { return }
  if (Test-Path -LiteralPath $Path) {
    $Rows | Export-Csv -LiteralPath $Path -NoTypeInformation -Encoding utf8 -Append
  } else {
    $Rows | Export-Csv -LiteralPath $Path -NoTypeInformation -Encoding utf8
  }
}

@{
  scenario = $Scenario
  startedAt = $startedAt.ToString("o")
  requestedIntervalSeconds = $IntervalSeconds
  requestedDurationSeconds = $DurationSeconds
  rawCounterPath = $counterPath
  counterProvider = "Windows CIM formatted performance data"
  counterUnit = "integer percent of named physical GPU engine scheduling interval; per PID instance; not whole-card percent"
  writeThresholdPercent = $WriteThresholdPercent
  stopFile = $stopPath
  host = $env:COMPUTERNAME
  processId = $PID
} | ConvertTo-Json | Set-Content -LiteralPath $metadataPath -Encoding utf8

$sampleIndex = 0
try {
  while ((Get-Date) -lt $deadline -and -not (Test-Path -LiteralPath $stopPath)) {
    $iterationStart = Get-Date
    $timestamp = $iterationStart.ToString("o")
    $sampleIndex++
    try {
      $processes = @{}
      foreach ($process in @(Get-CimInstance Win32_Process)) {
        $processes[[int]$process.ProcessId] = $process
      }

      $samples = @(Get-CimInstance -ClassName $counterProvider)
      $rows = New-Object System.Collections.ArrayList
      $active = New-Object System.Collections.ArrayList

      foreach ($sample in $samples) {
        $instanceName = [string]$sample.Name
        if ($instanceName -notmatch '^pid_(\d+)_luid_(0x[0-9a-f]+)_(0x[0-9a-f]+)_phys_(\d+)_eng_(\d+)_engtype_(.+)$') {
          continue
        }
        $processId = [int]$Matches[1]
        $luid = "$($Matches[2])_$($Matches[3])".ToUpperInvariant()
        $physicalIndex = [int]$Matches[4]
        $engineIndex = [int]$Matches[5]
        $engineType = $Matches[6]
        $value = [double]$sample.UtilizationPercentage
        $process = $processes[$processId]
        $processName = if ($null -ne $process) { [string]$process.Name } else { "" }
        $creationTime = if ($null -ne $process) { [string]$process.CreationDate } else { "" }
        $row = [pscustomobject]@{
          Timestamp = $timestamp
          SampleIndex = $sampleIndex
          Scenario = $Scenario
          Pid = $processId
          ProcessName = $processName
          ProcessCreationTime = $creationTime
          CounterInstance = $instanceName
          CounterPath = $counterPath
          CounterName = "Utilization Percentage"
          Unit = "IntegerPercentOfNamedEngineInterval"
          AdapterLuid = $luid
          PhysicalIndex = $physicalIndex
          EngineIndex = $engineIndex
          EngineType = $engineType
          CookedValue = $value
        }
        if ($value -ge $WriteThresholdPercent) { [void]$rows.Add($row) }
        if ($value -gt 0) { [void]$active.Add($row) }
      }

      Write-CsvRows -Rows @($rows) -Path $rawCsv
      $top = @($active | Sort-Object CookedValue -Descending | Select-Object -First 1)
      $summary = [pscustomobject]@{
        Timestamp = $timestamp
        SampleIndex = $sampleIndex
        Scenario = $Scenario
        EnumeratedCounterInstances = $samples.Count
        ActiveCounterInstances = $active.Count
        ActivePidCount = @($active | Select-Object -ExpandProperty Pid -Unique).Count
        MaximumSinglePidEnginePercent = if ($top.Count -gt 0) { $top[0].CookedValue } else { 0 }
        TopPid = if ($top.Count -gt 0) { $top[0].Pid } else { "" }
        TopProcessName = if ($top.Count -gt 0) { $top[0].ProcessName } else { "" }
        TopAdapterLuid = if ($top.Count -gt 0) { $top[0].AdapterLuid } else { "" }
        TopEngineIndex = if ($top.Count -gt 0) { $top[0].EngineIndex } else { "" }
        TopEngineType = if ($top.Count -gt 0) { $top[0].EngineType } else { "" }
        CollectionElapsedSeconds = ((Get-Date) - $iterationStart).TotalSeconds
      }
      Write-CsvRows -Rows @($summary) -Path $summaryCsv
    } catch {
      "$(Get-Date -Format o) sample=$sampleIndex $($_.Exception.ToString())" | Add-Content -LiteralPath $errorLog -Encoding utf8
    }

    $remaining = $IntervalSeconds - ((Get-Date) - $iterationStart).TotalSeconds
    if ($remaining -gt 0) { Start-Sleep -Milliseconds ([int]($remaining * 1000)) }
  }
} finally {
  @{
    scenario = $Scenario
    startedAt = $startedAt.ToString("o")
    endedAt = (Get-Date).ToString("o")
    requestedIntervalSeconds = $IntervalSeconds
    requestedDurationSeconds = $DurationSeconds
    completedSamples = $sampleIndex
    rawCounterPath = $counterPath
    counterProvider = "Windows CIM formatted performance data"
    counterUnit = "integer percent of named physical GPU engine scheduling interval; per PID instance; not whole-card percent"
    writeThresholdPercent = $WriteThresholdPercent
    stopFile = $stopPath
    host = $env:COMPUTERNAME
    processId = $PID
  } | ConvertTo-Json | Set-Content -LiteralPath $metadataPath -Encoding utf8
}
