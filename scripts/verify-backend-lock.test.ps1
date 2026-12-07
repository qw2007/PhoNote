param(
  [string]$Platform = "",
  [string]$LockPath = ""
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
if (-not $Platform) {
  $Platform = Join-Path (Split-Path $root -Parent) "DRiver-api"
}
if (-not $LockPath) {
  $LockPath = Join-Path $root "backend\backend-lock.json"
}

$verifier = Join-Path $PSScriptRoot "verify-backend-lock.ps1"
if (-not (Test-Path $verifier)) {
  throw "缺少后端锁定验证脚本：$verifier"
}

& $verifier -Platform $Platform -LockPath $LockPath -AllowDirty
if ($LASTEXITCODE -ne 0) {
  throw "当前后端 checkout 应通过锁定验证"
}

$buildScript = Get-Content (Join-Path $root "scripts\build-backend.ps1") -Raw
if ($buildScript -notmatch "verify-backend-lock\.ps1") {
  throw "后端构建脚本没有调用锁定验证"
}
if ($buildScript -notmatch "phonote-backend\.build\.json") {
  throw "后端构建脚本没有写出构建来源信息"
}
if ($buildScript -notmatch "pyinstallerExitCode") {
  throw "后端构建脚本没有安全处理 PyInstaller 的 stderr"
}

$packageScript = Get-Content (Join-Path $root "scripts\package.ps1") -Raw
if ($packageScript -notmatch "phonote-backend\.build\.json") {
  throw "桌面打包脚本没有携带构建来源信息"
}

$temporary = Join-Path ([System.IO.Path]::GetTempPath()) "phonote-backend-lock-$PID.json"
try {
  $lock = Get-Content $LockPath -Raw | ConvertFrom-Json
  $lock.commit = "0000000000000000000000000000000000000000"
  $lock | ConvertTo-Json -Depth 5 | Set-Content $temporary -Encoding UTF8

  $failed = $false
  try {
    & $verifier -Platform $Platform -LockPath $temporary -AllowDirty
    $failed = $LASTEXITCODE -ne 0
  } catch {
    $failed = $true
  }
  if (-not $failed) {
    throw "mismatched commit should fail"
  }
} finally {
  Remove-Item $temporary -Force -ErrorAction SilentlyContinue
}

"backend lock tests passed"
