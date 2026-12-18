<#
.SYNOPSIS
Prepare a self-contained Windows x64 CUA worker runtime for the Windows Sandbox.

.DESCRIPTION
Installs the exact DSH release and the supergateway bridge into a directory that
the DSH CUA Sandbox plugin later shares read-only into the sandbox. The plugin
calls this script automatically when its runtime is missing or incomplete.
Copies node.exe from the host so the guest needs no Node/npm installation. The
guest needs no network for npm.

Only the host is modified (under -RuntimeDir). Re-run with -Force to reinstall.
#>
[CmdletBinding()]
param(
  [string]$RuntimeDir = (Join-Path (Split-Path -Parent $PSScriptRoot) 'runtime'),
  [string]$DshVersion = '0.3.0-rc.3',
  [string]$SupergatewayVersion = '4.5.0',
  [string]$NodeExe = '',
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

if (-not $NodeExe) {
  $nodeCommand = Get-Command node -ErrorAction Stop
  $NodeExe = $nodeCommand.Source
}
$NodeExe = (Resolve-Path -LiteralPath $NodeExe).Path
$RuntimeDir = [System.IO.Path]::GetFullPath($RuntimeDir)
$markerPath = Join-Path $RuntimeDir 'worker-runtime.json'

if ((Test-Path -LiteralPath $markerPath) -and -not $Force) {
  Write-Host "Worker runtime already prepared: $RuntimeDir"
  Write-Host 'Re-run with -Force to reinstall.'
  exit 0
}

New-Item -ItemType Directory -Force -Path $RuntimeDir | Out-Null
$packageJson = Join-Path $RuntimeDir 'package.json'
$package = [ordered]@{
  name = 'dsh-cua-sandbox-worker-runtime'
  version = '0.0.0'
  private = $true
  description = 'Self-contained runtime for the DSH CUA worker inside Windows Sandbox'
  dependencies = [ordered]@{
    '@deepseek-ai/dsh' = $DshVersion
    'supergateway' = $SupergatewayVersion
  }
}
$package | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $packageJson -Encoding UTF8

Write-Host "Copying node.exe ($NodeExe) ..."
Copy-Item -LiteralPath $NodeExe -Destination (Join-Path $RuntimeDir 'node.exe') -Force

Push-Location $RuntimeDir
try {
  Write-Host "npm install (DSH $DshVersion, supergateway $SupergatewayVersion) ..."
  & npm install --no-audit --no-fund --omit=dev --include=optional
  if ($LASTEXITCODE -ne 0) {
    throw "npm install failed in $RuntimeDir (exit $LASTEXITCODE)"
  }
} finally {
  Pop-Location
}

$required = @(
  (Join-Path $RuntimeDir 'node.exe'),
  (Join-Path $RuntimeDir 'node_modules\@deepseek-ai\dsh\lib\bin.js'),
  (Join-Path $RuntimeDir 'node_modules\@deepseek-ai\dsh-cua-mcp\package.json'),
  (Join-Path $RuntimeDir 'node_modules\@deepseek-ai\dsh-cua-windows\native\bin\win-x64\dsh-cua-windows.exe'),
  (Join-Path $RuntimeDir 'node_modules\supergateway\dist\index.js')
)
foreach ($requiredPath in $required) {
  if (-not (Test-Path -LiteralPath $requiredPath)) {
    throw "Runtime is incomplete: missing $requiredPath"
  }
}

$installedDsh = (Get-Content -LiteralPath (Join-Path $RuntimeDir 'node_modules\@deepseek-ai\dsh\package.json') -Raw | ConvertFrom-Json).version
$installedGateway = (Get-Content -LiteralPath (Join-Path $RuntimeDir 'node_modules\supergateway\package.json') -Raw | ConvertFrom-Json).version
$runtimeInfo = [ordered]@{
  schemaVersion = 1
  preparedAt = (Get-Date).ToString('o')
  node = (& (Join-Path $RuntimeDir 'node.exe') --version)
  dsh = $installedDsh
  supergateway = $installedGateway
  helper = 'node_modules\@deepseek-ai\dsh-cua-windows\native\bin\win-x64\dsh-cua-windows.exe'
}
$runtimeInfo | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $markerPath -Encoding UTF8

Write-Host ''
Write-Host "Prepared $RuntimeDir"
$runtimeInfo.GetEnumerator() | ForEach-Object { Write-Host ("  {0}: {1}" -f $_.Key, $_.Value) }
