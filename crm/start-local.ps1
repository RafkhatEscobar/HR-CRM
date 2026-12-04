$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
& (Join-Path $PSScriptRoot 'runtime/windows/node.exe') (Join-Path $PSScriptRoot 'scripts/start-home.mjs')
exit $LASTEXITCODE
