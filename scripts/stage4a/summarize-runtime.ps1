[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$InputCsv,

  [Parameter(Mandatory = $true)]
  [string]$OutputCsv
)

$ErrorActionPreference = "Stop"
$rows = @(Import-Csv -LiteralPath $InputCsv)
if ($rows.Count -eq 0) { throw "No process samples found in $InputCsv" }

function Get-Number {
  param([object]$Value)
  if ($null -eq $Value -or [string]::IsNullOrWhiteSpace([string]$Value)) { return $null }
  return [double]::Parse([string]$Value, [Globalization.CultureInfo]::InvariantCulture)
}

function Get-Percentile {
  param(
    [double[]]$Values,
    [double]$Percentile
  )
  if ($Values.Count -eq 0) { return $null }
  $ordered = @($Values | Sort-Object)
  $index = [math]::Ceiling(($Percentile / 100.0) * $ordered.Count) - 1
  $index = [math]::Max(0, [math]::Min($ordered.Count - 1, $index))
  return $ordered[$index]
}

$summary = foreach ($group in ($rows | Group-Object Scenario,SessionIdentity,Role)) {
  $sample = $group.Group[0]
  $cpu = @($group.Group | ForEach-Object { Get-Number $_.CpuPercentMachine } | Where-Object { $null -ne $_ })
  $private = @($group.Group | ForEach-Object { Get-Number $_.PrivateBytes } | Where-Object { $null -ne $_ })
  $working = @($group.Group | ForEach-Object { Get-Number $_.WorkingSetBytes } | Where-Object { $null -ne $_ })
  $handles = @($group.Group | ForEach-Object { Get-Number $_.HandleCount } | Where-Object { $null -ne $_ })
  $threads = @($group.Group | ForEach-Object { Get-Number $_.ThreadCount } | Where-Object { $null -ne $_ })
  $gpu = @($group.Group | ForEach-Object { Get-Number $_.GpuEngineMaxPercent } | Where-Object { $null -ne $_ })
  $dedicated = @($group.Group | ForEach-Object { Get-Number $_.GpuDedicatedBytes } | Where-Object { $null -ne $_ })
  $shared = @($group.Group | ForEach-Object { Get-Number $_.GpuSharedBytes } | Where-Object { $null -ne $_ })
  $timestamps = @($group.Group | ForEach-Object { [datetimeoffset]::Parse($_.Timestamp) } | Sort-Object)

  [pscustomobject][ordered]@{
    Scenario = $sample.Scenario
    SessionIdentity = $sample.SessionIdentity
    Role = $sample.Role
    Samples = $group.Count
    FirstTimestamp = $timestamps[0].ToString("o")
    LastTimestamp = $timestamps[-1].ToString("o")
    CpuMachineMeanPercent = if ($cpu.Count) { ($cpu | Measure-Object -Average).Average } else { $null }
    CpuMachineP95Percent = Get-Percentile -Values $cpu -Percentile 95
    CpuMachinePeakPercent = if ($cpu.Count) { ($cpu | Measure-Object -Maximum).Maximum } else { $null }
    GpuEngineMaxMeanPercent = if ($gpu.Count) { ($gpu | Measure-Object -Average).Average } else { $null }
    GpuEngineMaxP95Percent = Get-Percentile -Values $gpu -Percentile 95
    GpuEngineMaxPeakPercent = if ($gpu.Count) { ($gpu | Measure-Object -Maximum).Maximum } else { $null }
    PrivateBytesFirst = if ($private.Count) { $private[0] } else { $null }
    PrivateBytesLast = if ($private.Count) { $private[-1] } else { $null }
    PrivateBytesPeak = if ($private.Count) { ($private | Measure-Object -Maximum).Maximum } else { $null }
    WorkingSetFirst = if ($working.Count) { $working[0] } else { $null }
    WorkingSetLast = if ($working.Count) { $working[-1] } else { $null }
    WorkingSetPeak = if ($working.Count) { ($working | Measure-Object -Maximum).Maximum } else { $null }
    HandleFirst = if ($handles.Count) { $handles[0] } else { $null }
    HandleLast = if ($handles.Count) { $handles[-1] } else { $null }
    HandlePeak = if ($handles.Count) { ($handles | Measure-Object -Maximum).Maximum } else { $null }
    ThreadFirst = if ($threads.Count) { $threads[0] } else { $null }
    ThreadLast = if ($threads.Count) { $threads[-1] } else { $null }
    ThreadPeak = if ($threads.Count) { ($threads | Measure-Object -Maximum).Maximum } else { $null }
    GpuDedicatedFirst = if ($dedicated.Count) { $dedicated[0] } else { $null }
    GpuDedicatedLast = if ($dedicated.Count) { $dedicated[-1] } else { $null }
    GpuDedicatedPeak = if ($dedicated.Count) { ($dedicated | Measure-Object -Maximum).Maximum } else { $null }
    GpuSharedFirst = if ($shared.Count) { $shared[0] } else { $null }
    GpuSharedLast = if ($shared.Count) { $shared[-1] } else { $null }
    GpuSharedPeak = if ($shared.Count) { ($shared | Measure-Object -Maximum).Maximum } else { $null }
  }
}

$summary | Export-Csv -LiteralPath $OutputCsv -NoTypeInformation -Encoding utf8
