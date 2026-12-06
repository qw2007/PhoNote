param(
  [Parameter(Mandatory = $true)]
  [string]$Platform,
  [string]$LockPath = "",
  [string]$ProductRoot = "",
  [switch]$AllowDirty
)

$ErrorActionPreference = "Stop"

if (-not $LockPath) {
  $ProductRoot = if ($ProductRoot) { $ProductRoot } else { Split-Path -Parent $PSScriptRoot }
  $LockPath = Join-Path $ProductRoot "backend\backend-lock.json"
} elseif (-not $ProductRoot) {
  $ProductRoot = Split-Path -Parent $PSScriptRoot
}

$Platform = (Resolve-Path $Platform).Path
$LockPath = (Resolve-Path $LockPath).Path
$ProductRoot = (Resolve-Path $ProductRoot).Path

$lock = Get-Content $LockPath -Raw -Encoding UTF8 | ConvertFrom-Json
$required = @("repository", "commit", "platformVersion", "pluginVersion", "productVersion", "python")
foreach ($name in $required) {
  if (-not $lock.$name) {
    throw "后端锁定文件缺少字段：$name"
  }
}

function GitValue([string[]]$Arguments) {
  $value = & git -C $Platform @Arguments 2>&1
  if ($LASTEXITCODE -ne 0) {
    throw "Git 命令失败：git -C $Platform $($Arguments -join ' ') $value"
  }
  return ($value | Out-String).Trim()
}

function NormalizeRemote([string]$Url) {
  return ($Url.Trim().TrimEnd("/") -replace "\.git$", "")
}

$actualRemote = NormalizeRemote (GitValue @("remote", "get-url", "origin"))
$expectedRemote = NormalizeRemote ([string]$lock.repository)
if ($actualRemote -ne $expectedRemote) {
  throw "DRiver-api remote 不匹配：期望 $($lock.repository)，实际 $actualRemote"
}

$actualCommit = GitValue @("rev-parse", "HEAD")
if ($actualCommit -ne [string]$lock.commit) {
  throw "DRiver-api commit 不匹配：期望 $($lock.commit)，实际 $actualCommit"
}

if (-not $AllowDirty) {
  $dirty = GitValue @("status", "--porcelain")
  if ($dirty) {
    throw "DRiver-api 工作树有未提交修改。发布构建请先提交，临时本地构建可传 -AllowDirty。$dirty"
  }
}

$pyproject = Get-Content (Join-Path $Platform "pyproject.toml") -Raw -Encoding UTF8
$platformVersion = [regex]::Match($pyproject, '(?m)^version\s*=\s*"([^"]+)"').Groups[1].Value
$pythonFloor = [regex]::Match($pyproject, '(?m)^requires-python\s*=\s*"([^"]+)"').Groups[1].Value
$plugin = Get-Content (Join-Path $Platform "src\driver_platform\plugins\pho_note\plugin.py") -Raw -Encoding UTF8
$pluginVersion = [regex]::Match($plugin, '(?m)^\s*version\s*=\s*"([^"]+)"').Groups[1].Value
$package = Get-Content (Join-Path $ProductRoot "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json

if ($platformVersion -ne [string]$lock.platformVersion) {
  throw "DRiver-api 平台版本不匹配：期望 $($lock.platformVersion)，实际 $platformVersion"
}
if ($pluginVersion -ne [string]$lock.pluginVersion) {
  throw "pho_note 插件版本不匹配：期望 $($lock.pluginVersion)，实际 $pluginVersion"
}
if ($package.version -ne [string]$lock.productVersion) {
  throw "PhoNote 产品版本不匹配：期望 $($lock.productVersion)，实际 $($package.version)"
}
if ($pythonFloor -ne [string]$lock.python) {
  throw "Python 版本要求不匹配：期望 $($lock.python)，实际 $pythonFloor"
}

"backend lock ok: $actualCommit / PhoNote $($package.version) / Driver Platform $platformVersion / pho_note $pluginVersion"
