<#
.SYNOPSIS
Starts the DSH CUA MCP worker inside a Windows Sandbox (Windows PowerShell 5.1 compatible).

.DESCRIPTION
Runs inside the sandbox as the logged-in WDAGUtilityAccount. It starts
supergateway on 0.0.0.0:<Port> in stateful Streamable HTTP mode and gives it a
stdio child that runs `dsh --profile cua-mcp --patch <cua-mcp.patch.yml>`.

The three absolute defaults are the paths mapped by the DSH plugin's
Windows Sandbox controller. The parameters exist so this script can also be
exercised on the host with a different directory layout.

All environment variables are inherited by supergateway and by its DSH child:
  DSH_HOME                 writable directory under the host-writable out share
  DSH_CUA_WORKSPACE        program working directory
  DSH_CUA_CONSENT=allow    the host mcp-client has no elicitation support
  DSH_PERMISSION_MODE      danger-full-access: the VM is the isolation boundary
  SUPERGATEWAY_API_KEY     random bearer token created by the host per boot
#>
[CmdletBinding()]
param(
  [string]$RuntimeDir = 'C:\cua-worker\runtime',
  [string]$RunDir = 'C:\cua-worker\run',
  [string]$OutDir = 'C:\cua-worker-out',
  [int]$Port = 8123
)

$ErrorActionPreference = 'Stop'
$logPath = Join-Path $OutDir 'worker.log'

function Write-WorkerLog([string]$message) {
  $line = '{0} {1}' -f (Get-Date).ToString('o'), $message
  Add-Content -LiteralPath $logPath -Value $line
}

try {
  New-Item -ItemType Directory -Force -Path $OutDir, (Join-Path $OutDir 'dsh-home'), (Join-Path $OutDir 'workspace') | Out-Null
  Write-WorkerLog "start-cua-worker begin runtime=$RuntimeDir run=$RunDir out=$OutDir port=$Port"
  Write-WorkerLog ("user=" + [System.Security.Principal.WindowsIdentity]::GetCurrent().Name)

  $node = Join-Path $RuntimeDir 'node.exe'
  $dsh = Join-Path $RuntimeDir 'node_modules\@deepseek-ai\dsh\lib\bin.js'
  $gateway = Join-Path $RuntimeDir 'node_modules\supergateway\dist\index.js'
  $launchCmd = Join-Path $RunDir 'launch-cua-mcp.cmd'
  $tokenFile = Join-Path $RunDir 'token.txt'
  foreach ($path in @($node, $dsh, $gateway, $launchCmd, $tokenFile)) {
    if (-not (Test-Path -LiteralPath $path)) { throw "missing $path" }
  }

  $token = (Get-Content -LiteralPath $tokenFile -Raw).Trim()
  if (-not $token) { throw 'the worker token file is empty' }

  $env:DSH_HOME = Join-Path $OutDir 'dsh-home'
  $env:DSH_CUA_WORKSPACE = Join-Path $OutDir 'workspace'
  $env:DSH_CUA_CONSENT = 'allow'
  $env:DSH_PERMISSION_MODE = 'danger-full-access'
  $env:SUPERGATEWAY_API_KEY = $token

  $stdoutLog = Join-Path $OutDir 'supergateway.out.log'
  $stderrLog = Join-Path $OutDir 'supergateway.err.log'
  $gatewayArgs = @(
    $gateway,
    '--stdio', $launchCmd,
    '--outputTransport', 'streamableHttp',
    '--stateful',
    '--sessionTimeout', '604800000',
    '--port', [string]$Port,
    '--host', '0.0.0.0',
    '--streamableHttpPath', '/mcp',
    '--healthEndpoint', '/healthz'
  )

  Write-WorkerLog ("starting node {0} {1}" -f $node, ($gatewayArgs -join ' '))
  $process = Start-Process -FilePath $node -ArgumentList $gatewayArgs -NoNewWindow -PassThru `
    -RedirectStandardOutput $stdoutLog -RedirectStandardError $stderrLog
  Write-WorkerLog ("supergateway pid=" + $process.Id)
  $process.WaitForExit()
  Write-WorkerLog ("supergateway exited exit=" + $process.ExitCode)
  exit $process.ExitCode
} catch {
  try { Write-WorkerLog ('FATAL ' + $_.Exception.ToString()) } catch { }
  exit 1
}
