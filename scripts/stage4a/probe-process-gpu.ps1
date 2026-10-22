[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [int]$ProcessId,

  [Parameter(Mandatory = $true)]
  [string]$OutputDirectory,

  [ValidateRange(5, 300)]
  [int]$DurationSeconds = 30,

  [ValidateRange(1, 30)]
  [int]$IntervalSeconds = 1,

  [ValidateRange(0, 100)]
  [double]$RedThresholdMeanPercent = 10
)

$ErrorActionPreference = "Stop"
$outputPath = [System.IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Path $outputPath -Force | Out-Null
$rawPath = Join-Path $outputPath "gpu-probe-raw.csv"
$summaryPath = Join-Path $outputPath "gpu-probe-summary.json"
$counterPath = "\GPU Engine(pid_${ProcessId}_*)\Utilization Percentage"
$deadline = (Get-Date).AddSeconds($DurationSeconds)
$rows = New-Object System.Collections.ArrayList
$sampleIndex = 0

while ((Get-Date) -lt $deadline) {
  $iterationStart = Get-Date
  $sampleIndex++
  $timestamp = $iterationStart.ToString("o")
  $samples = @((Get-Counter -Counter $counterPath -MaxSamples 1).CounterSamples)
  foreach ($sample in $samples) {
    if ($sample.InstanceName -notmatch '^pid_(\d+)_luid_(0x[0-9a-f]+)_(0x[0-9a-f]+)_phys_(\d+)_eng_(\d+)_engtype_(.+)$') {
      continue
    }
    [void]$rows.Add([pscustomobject]@{
      Timestamp = $timestamp
      SampleIndex = $sampleIndex
      Pid = [int]$Matches[1]
      AdapterLuid = "$($Matches[2])_$($Matches[3])".ToUpperInvariant()
      PhysicalIndex = [int]$Matches[4]
      EngineIndex = [int]$Matches[5]
      EngineType = $Matches[6]
      CookedValue = [double]$sample.CookedValue
      CounterPath = $sample.Path
      Unit = "PercentOfNamedEngineInterval"
    })
  }
  $remaining = $IntervalSeconds - ((Get-Date) - $iterationStart).TotalSeconds
  if ($remaining -gt 0) { Start-Sleep -Milliseconds ([int]($remaining * 1000)) }
}

@($rows) | Export-Csv -LiteralPath $rawPath -NoTypeInformation -Encoding utf8
$perTimestampMax = @($rows | Group-Object Timestamp | ForEach-Object {
  $_.Group | Sort-Object CookedValue -Descending | Select-Object -First 1
})
$values = @($perTimestampMax | ForEach-Object { [double]$_.CookedValue })
$mean = if ($values.Count -gt 0) { ($values | Measure-Object -Average).Average } else { $null }
$peak = if ($values.Count -gt 0) { ($values | Measure-Object -Maximum).Maximum } else { $null }
$dominant = @($perTimestampMax | Group-Object AdapterLuid,EngineIndex,EngineType | Sort-Object Count -Descending | Select-Object -First 1)
$isRed = $null -ne $mean -and $mean -ge $RedThresholdMeanPercent
$summary = [ordered]@{
  processId = $ProcessId
  requestedDurationSeconds = $DurationSeconds
  intervalSeconds = $IntervalSeconds
  timestampSamples = $values.Count
  rawEngineRows = $rows.Count
  maximumSingleEngineMeanPercent = $mean
  maximumSingleEnginePeakPercent = $peak
  dominantEngine = if ($dominant.Count -gt 0) { $dominant[0].Name } else { "" }
  metricDefinition = "maximum per-PID named-engine utilization per timestamp; not whole-card utilization"
  redThresholdMeanPercent = $RedThresholdMeanPercent
  reproducedHighGpuSignal = $isRed
}
$summary | ConvertTo-Json | Set-Content -LiteralPath $summaryPath -Encoding utf8
$summary | ConvertTo-Json

if ($isRed) { exit 2 }
exit 0
