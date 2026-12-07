param(
  [string]$Python = "",
  [string]$Platform = "",
  [string]$OutDir = "",
  [switch]$AllowDirty,
  [switch]$SkipLockVerification
)

# 把平台侧的 pho_note 插件（含手机版页面）打成单文件 sidecar。
# 用法：先设 PHONOTE_PLATFORM 指向「驱动平台」仓库根（含 src/ 与 .venv/），再执行本脚本。
# 也可以用 -Platform / -Python / -OutDir 显式覆盖；默认值不写死任何人的机器路径。
$ErrorActionPreference = "Stop"
if (-not $Platform) {
  $Platform = $env:PHONOTE_PLATFORM
}
if (-not $Platform) {
  throw "Set PHONOTE_PLATFORM to the driver platform checkout or pass -Platform."
}
$Platform = (Resolve-Path $Platform).Path
if (-not $Python) {
  $Python = Join-Path $Platform ".venv\Scripts\python.exe"
}
if (-not (Test-Path $Python)) {
  throw "Python executable not found: $Python"
}
if (-not (Test-Path (Join-Path $Platform "src\driver_platform"))) {
  throw "Driver platform source tree not found under $Platform"
}
if (-not $OutDir) {
  $OutDir = Join-Path (Split-Path $PSScriptRoot -Parent) "backend\bin"
}

if (-not $SkipLockVerification) {
  $verifier = Join-Path $PSScriptRoot "verify-backend-lock.ps1"
  if (-not (Test-Path $verifier)) {
    throw "Backend lock verifier not found: $verifier"
  }
  & $verifier -Platform $Platform -AllowDirty:$AllowDirty
  if ($LASTEXITCODE -ne 0) {
    throw "Backend lock verification failed: $LASTEXITCODE"
  }
}

# 构建目录放在 $Platform\.tmp 里：PyInstaller 会大量写临时文件，
# 放在平台工作区可以避免目标仓库的权限/忽略规则问题，构建完再复制到 $OutDir。
$work = Join-Path $Platform ".tmp\pyi-backend"
$dist = Join-Path $Platform ".tmp\pyi-dist"
$Sidecar = Join-Path (Split-Path $PSScriptRoot -Parent) "backend\sidecar.py"
if (-not (Test-Path $Sidecar)) {
  throw "Sidecar not found: $Sidecar"
}

if (Test-Path $work) { Remove-Item -Recurse -Force $work }
if (Test-Path $dist) { Remove-Item -Recurse -Force $dist }

Push-Location $Platform
try {
  $previousErrorActionPreference = $ErrorActionPreference
  try {
    # Windows PowerShell promotes native stderr to a terminating error when the
    # preference is Stop. PyInstaller writes normal progress messages to stderr.
    $ErrorActionPreference = "Continue"
    $pyinstallerOutput = & $Python -m PyInstaller `
      --noconfirm `
      --clean `
      --onefile `
      --name phonote-backend `
      --paths "$Platform\src" `
      --hidden-import uvicorn.logging `
      --hidden-import uvicorn.loops.auto `
      --hidden-import uvicorn.loops.asyncio `
      --hidden-import uvicorn.protocols.http.auto `
      --hidden-import uvicorn.protocols.http.h11_impl `
      --hidden-import uvicorn.protocols.websockets.auto `
      --hidden-import uvicorn.lifespan.on `
      --hidden-import uvicorn.lifespan.off `
      --hidden-import PIL `
      --hidden-import PIL.Image `
      --hidden-import prometheus_client `
      --collect-submodules driver_platform `
      --distpath $dist `
      --workpath $work `
      --specpath $work `
      "$Sidecar" 2>&1
    $pyinstallerExitCode = $LASTEXITCODE
  } finally {
    $ErrorActionPreference = $previousErrorActionPreference
  }
  $pyinstallerOutput | Select-Object -Last 5
  if ($pyinstallerExitCode -ne 0) { throw "PyInstaller failed: $pyinstallerExitCode" }
} finally {
  Pop-Location
}

New-Item -ItemType Directory -Force $OutDir | Out-Null
Copy-Item (Join-Path $dist "phonote-backend.exe") (Join-Path $OutDir "phonote-backend.exe") -Force
$lockPath = Join-Path (Split-Path $PSScriptRoot -Parent) "backend\backend-lock.json"
$lock = Get-Content $lockPath -Raw -Encoding UTF8 | ConvertFrom-Json
$actualCommit = (& git -C $Platform rev-parse HEAD).Trim()
$provenance = [ordered]@{
  productVersion = [string]$lock.productVersion
  driverApiCommit = $actualCommit
  driverApiVersion = [string]$lock.platformVersion
  phoNotePluginVersion = [string]$lock.pluginVersion
  builtAtUtc = [DateTime]::UtcNow.ToString("O")
  dirtyAllowed = [bool]$AllowDirty
}
$provenancePath = Join-Path $OutDir "phonote-backend.build.json"
$provenance | ConvertTo-Json | Set-Content $provenancePath -Encoding UTF8
$info = Get-Item (Join-Path $OutDir "phonote-backend.exe")
"backend exe: $($info.Length) bytes -> $($info.FullName)"
"backend provenance: $provenancePath"
