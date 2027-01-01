$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
$runtime = Join-Path (Split-Path $root -Parent) 'tmp'
New-Item -ItemType Directory -Force -Path $runtime | Out-Null
$voice = Join-Path $runtime 'voice-runtime'
$brain = Join-Path $runtime 'reunion-model'
function Test-ReunionReady([string]$url) {
  try { return (Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2).StatusCode -eq 200 } catch { return $false }
}
function Start-ReunionService($exe, $arguments, $name) {
  $proc = Start-Process -FilePath $exe -ArgumentList $arguments -WindowStyle Hidden -WorkingDirectory $root -PassThru -RedirectStandardOutput "$runtime\$name-out.log" -RedirectStandardError "$runtime\$name-err.log"
  Write-Output "$name launched, PID $($proc.Id)"
}
if (!(Test-ReunionReady "http://127.0.0.1:8765/health") -and (Test-Path -LiteralPath "$voice\venv\Scripts\python.exe")) {
  $env:REUNION_VOICE = $voice
  Start-ReunionService "$voice\venv\Scripts\python.exe" @('-B','tools/reunion-voice/server.py') 'reunion-voice'
}
if (!(Test-ReunionReady "http://127.0.0.1:8766/health") -and (Test-Path -LiteralPath "$brain\engine\llama-server.exe") -and (Test-Path -LiteralPath "$brain\model.gguf")) {
  Start-ReunionService "$brain\engine\llama-server.exe" @('-m',('"' + $brain + '\model.gguf"'),'--host','127.0.0.1','--port','8766','-t','5','-c','4096','-np','1','--no-webui','--reasoning','off','--no-warmup','--log-disable') 'reunion-llm'
}
if (!(Test-ReunionReady "http://127.0.0.1:5814/__reunion/health")) {
  Start-ReunionService 'node' @(('"' + $root + '\node_modules\vite\bin\vite.js"'),'--host','127.0.0.1','--port','5814','--strictPort') 'reunion-web'
}
Start-Sleep -Seconds 6
Invoke-RestMethod -Uri 'http://127.0.0.1:5814/__reunion/health' -TimeoutSec 10
Write-Output 'http://127.0.0.1:5814/'
