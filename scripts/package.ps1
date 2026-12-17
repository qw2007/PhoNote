# 把 PhoNote 打成一个自带后端的便携版：dist\PhoNote-win32-x64\PhoNote.exe（外加同名 zip）。
#
# 做法就是 Electron 的「resources/app」约定：复制 electron 发行版，把我们的 JS 与
# phonote-backend.exe 放进 resources\app，Electron 会优先加载它而不是 default_app.asar。
# 不引 electron-builder：它要联网下 winCodeSign / nsis 之类的二进制，本机 github.com 不通。

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$pkg = Get-Content (Join-Path $root "package.json") -Raw -Encoding UTF8 | ConvertFrom-Json
$version = $pkg.version
$out = Join-Path $root "dist\PhoNote-win32-x64"
$electronDist = Join-Path $root "node_modules\electron\dist"
$backend = Join-Path $root "backend\bin\phonote-backend.exe"
$backendInfo = Join-Path $root "backend\bin\phonote-backend.build.json"

if (-not (Test-Path $electronDist)) { throw "找不到 electron 发行版：$electronDist（先 npm install 并跑 node node_modules/electron/install.js）" }
if (-not (Test-Path $backend)) { throw "找不到后端：$backend（先按 README 里的 PyInstaller 步骤构建）" }
if (-not (Test-Path $backendInfo)) { throw "找不到后端构建来源信息：$backendInfo（请重新构建后端）" }

node (Join-Path $PSScriptRoot "prepare-math.cjs")
if ($LASTEXITCODE -ne 0) { throw "无法准备离线公式资源" }
if (Test-Path $out) { Remove-Item $out -Recurse -Force }
New-Item -ItemType Directory -Force -Path $out | Out-Null
Get-ChildItem -LiteralPath $electronDist | Where-Object { $_.Name -ne "electron.exe" } | Copy-Item -Destination $out -Recurse -Force

# 保留原始 Electron 发行版，在输出目录生成带 PhoNote 图标和版本信息的启动程序。
$exeNew = Join-Path $out "PhoNote.exe"
node (Join-Path $PSScriptRoot "brand-portable.cjs")
if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $exeNew)) { throw "生成便携版启动程序失败" }

$appDir = Join-Path $out "resources\app"
New-Item -ItemType Directory -Force -Path $appDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $appDir "backend\bin") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $appDir "renderer") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $appDir "desktop") | Out-Null

Copy-Item (Join-Path $root "main.js") $appDir -Force
Copy-Item (Join-Path $root "preload.js") $appDir -Force
Copy-Item (Join-Path $root "desktop\*.js") (Join-Path $appDir "desktop") -Force
Copy-Item (Join-Path $root "renderer\*.js") (Join-Path $appDir "renderer") -Force
Copy-Item (Join-Path $root "renderer\*.html") (Join-Path $appDir "renderer") -Force
Copy-Item (Join-Path $root "renderer\*.css") (Join-Path $appDir "renderer") -Force
Copy-Item -LiteralPath (Join-Path $root "renderer\assets") -Destination (Join-Path $appDir "renderer") -Recurse -Force
Copy-Item $backend (Join-Path $appDir "backend\bin") -Force
Copy-Item $backendInfo (Join-Path $appDir "backend\bin") -Force

# 应用自己的 package.json：不能带 devDependencies，否则会被当成要装依赖
$appPkg = [ordered]@{
  name    = "phonote"
  version = $version
  private = $true
  main    = "main.js"
  description = "网课截图 → AI 笔记（自带本机后端）"
}
$appPkg | ConvertTo-Json -Depth 3 | Set-Content (Join-Path $appDir "package.json") -Encoding utf8

# default_app.asar 是 electron 的兜底 app，留着只会让人误以为加载的是它
Remove-Item (Join-Path $out "resources\default_app.asar") -Force -ErrorAction SilentlyContinue

$zip = Join-Path $root "dist\PhoNote-$version-win32-x64.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $out "*") -DestinationPath $zip -CompressionLevel Optimal

$exeBytes = (Get-Item $exeNew).Length
$totalMB = [math]::Round(((Get-ChildItem $out -Recurse -File | Measure-Object -Property Length -Sum).Sum / 1MB), 1)
$zipMB = [math]::Round(((Get-Item $zip).Length / 1MB), 1)
"ok: $exeNew"
"launcher-bytes: $exeBytes"
"app-dir: $totalMB MB"
"zip: $zip ($zipMB MB)"
