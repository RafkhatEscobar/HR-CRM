$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Join-Path $PSScriptRoot 'crm')
$nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
if (!$nodeCommand) { throw 'Install Node.js 24 or newer, then run again.' }
$nodeBinary = $nodeCommand.Source
$nodeVersion = & $nodeBinary -p process.versions.node
if ([int]$nodeVersion.Split('.')[0] -lt 24) { throw 'Node.js 24 or newer is required.' }
if (!(Test-Path -LiteralPath 'node_modules/next/package.json')) {
    & npm.cmd ci
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed.' }
}
$env:NEXT_TELEMETRY_DISABLED = '1'
$env:NEXT_PUBLIC_HR_BASE_PATH = '/voronkahr'
$env:NEXT_TEST_WASM = '1'
$env:NEXT_TEST_WASM_DIR = Join-Path (Get-Location) 'node_modules/@next/swc-wasm-nodejs'
Write-Host 'CRM: http://127.0.0.1:1223/voronkahr'
& $nodeBinary 'node_modules/next/dist/bin/next' dev --webpack -p 1223 -H 127.0.0.1
exit $LASTEXITCODE
