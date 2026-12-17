# Build the installer and ZIP from one signed Windows app. Never publish here.
[CmdletBinding()]
param(
    [string]$Thumbprint = $env:PHONOTE_SIGNING_THUMBPRINT,
    [switch]$PreflightOnly
)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
if ($env:OS -ne 'Windows_NT') { throw 'Run the signing build on Windows.' }
if ($Thumbprint -notmatch '^[a-f0-9]{40}$') {
    throw 'Select a Windows code signing certificate using -Thumbprint or PHONOTE_SIGNING_THUMBPRINT.'
}
if ($env:ELECTRON_BUILDER_OFFLINE -eq 'true') { throw 'A trusted timestamp requires an online build.' }

# npm can pass PowerShell 7's module path to Windows PowerShell 5.1. Load
# the host's own Cert: provider even when the two versions are installed.
Import-Module "$PSHOME/Modules/Microsoft.PowerShell.Security/Microsoft.PowerShell.Security.psd1"
$cert = 'Cert:\CurrentUser\My', 'Cert:\LocalMachine\My' |
    ForEach-Object { Get-ChildItem -Path $_ -CodeSigningCert } |
    Where-Object { $_.Thumbprint -eq $Thumbprint -and $_.HasPrivateKey } | Select-Object -First 1
if (!$cert -or $cert.NotBefore -gt (Get-Date) -or $cert.NotAfter -le (Get-Date) -or
    $cert.Subject -eq $cert.Issuer -or !$cert.Verify()) {
    throw 'No matching trusted, current code signing certificate with a private key. No output created.'
}

$pkg = Get-Content package.json -Encoding UTF8 -Raw | ConvertFrom-Json
$version = $pkg.version
$lock = Get-Content backend/backend-lock.json -Encoding UTF8 -Raw | ConvertFrom-Json
$info = Get-Content backend/bin/phonote-backend.build.json -Encoding UTF8 -Raw | ConvertFrom-Json
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $version -ne $lock.productVersion -or
    $version -ne $info.productVersion -or $lock.commit -ne $info.driverApiCommit -or
    $lock.pluginVersion -ne $info.phoNotePluginVersion -or $info.dirtyAllowed -ne $false -or
    !(Test-Path -LiteralPath 'backend/bin/phonote-backend.exe' -PathType Leaf)) {
    throw 'Build the locked backend from a clean checkout before signing.'
}
Write-Host "Signing PhoNote $version with $($cert.Subject)"
if ($PreflightOnly) { return }

node scripts/prepare-math.cjs
if ($LASTEXITCODE) { throw 'Could not prepare the offline math assets.' }
$stage = New-Item -ItemType Directory -Path ('.tmp/sign-' + [guid]::NewGuid().ToString('N')) -Force
$build = Join-Path $stage.FullName 'build'
$config = $pkg.build
$config.directories.output = $build
$config | Add-Member -NotePropertyName forceCodeSigning -NotePropertyValue $true
# certificateSha1 identifies the certificate in the Windows store. Both digests use SHA-256.
$config.win | Add-Member -NotePropertyName signtoolOptions -NotePropertyValue @{
    certificateSha1 = $cert.Thumbprint
    signingHashAlgorithms = @('sha256')
    rfc3161TimeStampServer = 'http://timestamp.digicert.com'
}
$configFile = Join-Path $stage.FullName 'builder.json'
[IO.File]::WriteAllText($configFile, ($config | ConvertTo-Json -Depth 24))
node node_modules/electron-builder/cli.js --win nsis --x64 --publish never --config $configFile
if ($LASTEXITCODE) { throw 'Signed NSIS build failed.' }

$setup = Join-Path $build "PhoNote-Setup-$version-x64.exe"
$app = Join-Path $build 'win-unpacked'
$executables = 'PhoNote.exe', 'resources\app\backend\bin\phonote-backend.exe', 'resources\elevate.exe'
$files = @($setup) + @($executables | ForEach-Object { Join-Path $app $_ })
& "$PSScriptRoot/verify-windows-signature.ps1" -Path $files -Thumbprint $cert.Thumbprint

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = Join-Path $stage.FullName "PhoNote-$version-win32-x64.zip"
$check = Join-Path $stage.FullName 'extracted'
[IO.Compression.ZipFile]::CreateFromDirectory($app, $zip)
[IO.Compression.ZipFile]::ExtractToDirectory($zip, $check)
$copies = $executables | ForEach-Object { Join-Path $check $_ }
& "$PSScriptRoot/verify-windows-signature.ps1" -Path $copies -Thumbprint $cert.Thumbprint
node scripts/check-desktop.cjs (Join-Path $check 'PhoNote.exe')
if ($LASTEXITCODE) { throw 'Desktop checks failed on the extracted signed ZIP.' }

# Keep published downloads intact. Each signing attempt has a separate output directory.
$out = New-Item -ItemType Directory -Path "dist/signed/$version/$($stage.Name)" -Force
$hashes = foreach ($artifact in @($setup, $zip)) {
    $copy = Copy-Item -LiteralPath $artifact -Destination $out.FullName -PassThru
    $digest = (Get-FileHash -LiteralPath $copy.FullName -Algorithm SHA256).Hash
    if ($digest -ne (Get-FileHash -LiteralPath $artifact -Algorithm SHA256).Hash) { throw 'Copy failed.' }
    "$($digest.ToLowerInvariant())  $($copy.Name)"
}
$hashes | Set-Content (Join-Path $out.FullName "PhoNote-$version-SHA256SUMS.txt") -Encoding ASCII
Write-Host "Signed Windows artifacts: $($out.FullName)"
