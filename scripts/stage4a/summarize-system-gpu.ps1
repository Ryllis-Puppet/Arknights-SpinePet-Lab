[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$InputCsv,

  [Parameter(Mandatory = $true)]
  [string]$OutputDirectory
)

$ErrorActionPreference = "Stop"
$inputPath = [System.IO.Path]::GetFullPath($InputCsv)
$outputPath = [System.IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Path $outputPath -Force | Out-Null
$rows = @(Import-Csv -LiteralPath $inputPath)
if ($rows.Count -eq 0) { throw "No rows in $inputPath" }

function Get-Percentile {
  param([double[]]$Values, [double]$Percentile)
  if ($Values.Count -eq 0) { return $null }
  $sorted = @($Values | Sort-Object)
  $index = [math]::Ceiling($Percentile * $sorted.Count) - 1
  return $sorted[[math]::Max(0, [math]::Min($sorted.Count - 1, $index))]
}

$processEngineSummary = @($rows |
  Group-Object Pid,ProcessName,AdapterLuid,PhysicalIndex,EngineIndex,EngineType |
  ForEach-Object {
    $values = @($_.Group | ForEach-Object { [double]$_.CookedValue })
    $parts = $_.Name -split ', ', 6
    [pscustomobject]@{
      Pid = $parts[0]
      ProcessName = $parts[1]
      AdapterLuid = $parts[2]
      PhysicalIndex = $parts[3]
      EngineIndex = $parts[4]
      EngineType = $parts[5]
      Samples = $values.Count
      MeanPercent = ($values | Measure-Object -Average).Average
      P95Percent = Get-Percentile -Values $values -Percentile 0.95
      PeakPercent = ($values | Measure-Object -Maximum).Maximum
      NonzeroSamples = @($values | Where-Object { $_ -gt 0 }).Count
      MetricDefinition = "per-PID named-engine integer percentage; not whole-card utilization"
    }
  } | Sort-Object PeakPercent -Descending)
$processEngineSummary | Export-Csv -LiteralPath (Join-Path $outputPath "process-engine-summary.csv") -NoTypeInformation -Encoding utf8

$perTimestampEngine = @($rows |
  Group-Object Timestamp,AdapterLuid,PhysicalIndex,EngineIndex,EngineType |
  ForEach-Object {
    $parts = $_.Name -split ', ', 5
    [pscustomobject]@{
      Timestamp = $parts[0]
      AdapterLuid = $parts[1]
      PhysicalIndex = $parts[2]
      EngineIndex = $parts[3]
      EngineType = $parts[4]
      SumOfPerPidEnginePercent = ($_.Group | Measure-Object CookedValue -Sum).Sum
      ActivePidCount = @($_.Group | Where-Object { [double]$_.CookedValue -gt 0 } | Select-Object -ExpandProperty Pid -Unique).Count
      MetricDefinition = "sum of per-PID instances for one named physical engine; diagnostic aggregate, not whole-card utilization"
    }
  })
$perTimestampEngine | Export-Csv -LiteralPath (Join-Path $outputPath "per-timestamp-engine-sum.csv") -NoTypeInformation -Encoding utf8

$engineSummary = @($perTimestampEngine |
  Group-Object AdapterLuid,PhysicalIndex,EngineIndex,EngineType |
  ForEach-Object {
    $values = @($_.Group | ForEach-Object { [double]$_.SumOfPerPidEnginePercent })
    $parts = $_.Name -split ', ', 4
    [pscustomobject]@{
      AdapterLuid = $parts[0]
      PhysicalIndex = $parts[1]
      EngineIndex = $parts[2]
      EngineType = $parts[3]
      Samples = $values.Count
      MeanSumOfPerPidPercent = ($values | Measure-Object -Average).Average
      P95SumOfPerPidPercent = Get-Percentile -Values $values -Percentile 0.95
      PeakSumOfPerPidPercent = ($values | Measure-Object -Maximum).Maximum
      MetricDefinition = "sum of per-PID instances for one named physical engine; diagnostic aggregate, not whole-card utilization"
    }
  } | Sort-Object PeakSumOfPerPidPercent -Descending)
$engineSummary | Export-Csv -LiteralPath (Join-Path $outputPath "engine-summary.csv") -NoTypeInformation -Encoding utf8

[pscustomobject]@{
  InputRows = $rows.Count
  TimestampSamples = @($rows.Timestamp | Sort-Object -Unique).Count
  ProcessEngineGroups = $processEngineSummary.Count
  PhysicalEngineGroups = $engineSummary.Count
}
