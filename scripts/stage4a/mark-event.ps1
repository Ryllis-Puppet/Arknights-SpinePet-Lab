[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$OutputDirectory,

  [Parameter(Mandatory = $true)]
  [string]$Scenario,

  [Parameter(Mandatory = $true)]
  [string]$SessionIdentity,

  [Parameter(Mandatory = $true)]
  [string]$Event,

  [string]$Detail = ""
)

$ErrorActionPreference = "Stop"
$outputPath = [System.IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Path $outputPath -Force | Out-Null
$eventCsv = Join-Path $outputPath "events.csv"
$row = [pscustomobject][ordered]@{
  Timestamp = (Get-Date).ToString("o")
  Scenario = $Scenario
  SessionIdentity = $SessionIdentity
  Event = $Event
  Detail = $Detail
}
if (Test-Path -LiteralPath $eventCsv) {
  $row | Export-Csv -LiteralPath $eventCsv -NoTypeInformation -Encoding utf8 -Append
} else {
  $row | Export-Csv -LiteralPath $eventCsv -NoTypeInformation -Encoding utf8
}
