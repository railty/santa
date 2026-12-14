<#
.SYNOPSIS
  Starts the standalone Santa Local GPU Worker (Option B).
  Polls Supabase `santa_video_jobs` over outbound HTTPS, renders via ComfyUI/Replicate + ffmpeg,
  uploads final MP4 to Cloudflare R2, and emails the user via doggy.email.

.EXAMPLE
  .\start-local-worker.ps1
  .\start-local-worker.ps1 -Once
  .\start-local-worker.ps1 -Provider comfyui -PollMs 5000
#>
param(
  [ValidateSet("", "comfyui", "minimax", "replicate", "any")]
  [string]$Provider = "comfyui",
  [switch]$Once,
  [switch]$Drain,
  [int]$PollMs = 0,
  [string]$WorkerId = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$ServerDir = Join-Path $RepoRoot "server"

if ($Provider -eq "comfyui" -or $Provider -eq "minimax" -or $Provider -eq "replicate") {
  $env:VIDEO_PROVIDER = $Provider
}

$WorkerArgs = @()
if ($Provider) { $WorkerArgs += @("--provider", $Provider) }
if ($Once)     { $WorkerArgs += "--once" }
if ($Drain)    { $WorkerArgs += "--drain" }
if ($PollMs -ge 1000) { $WorkerArgs += @("--poll", "$PollMs") }
if ($WorkerId) { $WorkerArgs += @("--worker-id", $WorkerId) }

Push-Location $ServerDir
try {
  if ($WorkerArgs.Count -gt 0) {
    npx tsx src/worker/index.ts @WorkerArgs
  } else {
    npx tsx src/worker/index.ts
  }
} finally {
  Pop-Location
}
