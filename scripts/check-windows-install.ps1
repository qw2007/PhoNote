# Only run on disposable, hosted Windows runners. Never upgrade a developer's copy.
param([string]$From = 'clean')
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or $env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Use the Windows release verification workflow on a GitHub-hosted Windows runner.'
}

Set-Location (Split-Path -Parent $PSScriptRoot)
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$release = Get-Content "tests/releases/$version.json" -Raw | ConvertFrom-Json -AsHashtable
$lock = Get-Content backend/backend-lock.json -Raw | ConvertFrom-Json
if ($release.signed -isnot [bool] -or ($release.signed -and $release.signerThumbprint -notmatch '^[a-f0-9]{40}$')) {
    throw 'Signed releases must pin the expected signing certificate.'
}
$install = Join-Path $env:LOCALAPPDATA 'Programs\PhoNote'
$exe = Join-Path $install 'PhoNote.exe'
$uninstaller = Join-Path $install 'Uninstall PhoNote.exe'
$links = 'DesktopDirectory', 'Programs' | ForEach-Object {
    Join-Path ([Environment]::GetFolderPath($_)) 'PhoNote.lnk'
}

function Get-PhoNoteEntry {
    $key = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
    if (!(Test-Path -LiteralPath $key)) { return }
    Get-ItemProperty "$key\*" |
        Where-Object DisplayName -Match '^PhoNote( |$)'
}

function Invoke-Setup([string]$Path) {
    $process = Start-Process -FilePath $Path -WindowStyle Hidden -ArgumentList '/S', '/currentuser' -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "$Path exited with code $($process.ExitCode)" }
}

function Get-ReleaseFile([string]$Target, [string]$Name, [string]$Digest) {
    if ($Target -notmatch '^\d+\.\d+\.\d+$' -or $Digest -notmatch '^[a-f0-9]{64}$') {
        throw 'Expected a pinned release version and SHA-256.'
    }
    $path = Join-Path $env:RUNNER_TEMP $Name
    $url = "https://github.com/qw2007/PhoNote/releases/download/v$Target/$Name"
    curl.exe --fail --silent --show-error --location --retry 3 --max-time 240 --output $path -- $url
    if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $path).Hash -ne $Digest) {
        throw "Unverified release asset $Name"
    }
    Write-Host "Verified SHA-256 $Digest for $Name"
    return $path
}

function Install-PhoNote([string]$Target, [string]$Digest) {
    $path = Get-ReleaseFile $Target "PhoNote-Setup-$Target-x64.exe" $Digest
    if ($Target -eq $version -and $release.signed) {
        & "$PSScriptRoot/verify-windows-signature.ps1" -Path $path -Thumbprint $release.signerThumbprint
    }
    Invoke-Setup $path
    $entries = @(Get-PhoNoteEntry)
    Write-Host "Installed apps entries: $($entries.Count), version: $($entries.DisplayVersion)"
    if ($entries.Count -ne 1 -or $entries[0].DisplayVersion -ne $Target -or
        !$entries[0].UninstallString.Contains($uninstaller, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Missing, stale or duplicate entry under Installed apps.'
    }
    if ([version](Get-Item -LiteralPath $exe).VersionInfo.ProductVersion -ne [version]"$Target.0") {
        throw 'Unexpected product version.'
    }
    $shell = New-Object -ComObject WScript.Shell
    foreach ($shortcut in $links) {
        if (!(Test-Path -LiteralPath $shortcut) -or $shell.CreateShortcut($shortcut).TargetPath -ne $exe) {
            throw "Incorrect shortcut $shortcut"
        }
    }
    Write-Host "Installed $Target in the current user profile. Registry, desktop and Start menu verified."
}

foreach ($item in @($install, "$env:ProgramFiles\PhoNote") + $links) {
    if (Test-Path -LiteralPath $item) { throw "Unexpected existing installation at $item" }
}
if (Get-PhoNoteEntry) { throw 'Refusing to modify an existing installation.' }

if ($From -eq 'portable') {
    $zip = Get-ReleaseFile $version "PhoNote-$version-win32-x64.zip" $release.portableSha256
    $install = Join-Path $env:RUNNER_TEMP 'unpacked-portable'
    [IO.Compression.ZipFile]::ExtractToDirectory($zip, $install)
    $exe = Join-Path $install 'PhoNote.exe'
} elseif ($From -ne 'clean') {
    Install-PhoNote $From $release.upgradeFrom[$From]
    if ($From -eq '0.9.1') {
        # Keep the actual old executable so check-upgrade can seed a disposable library.
        $previous = Join-Path $env:RUNNER_TEMP 'previous'
        Copy-Item -LiteralPath $install -Destination $previous -Recurse
    }
}
if ($From -ne 'portable') { Install-PhoNote $version $release.installerSha256 }
$bin = Join-Path $install 'resources\app\backend\bin'
$info = Get-Content -LiteralPath "$bin\phonote-backend.build.json" -Raw | ConvertFrom-Json
if ($info.productVersion -ne $version -or $info.driverApiCommit -ne $lock.commit -or
    $info.phoNotePluginVersion -ne $lock.pluginVersion -or $info.dirtyAllowed -ne $false) {
    throw 'Unexpected bundled driver.'
}
if ($release.signed) {
    $signedFiles = @($exe, "$bin\phonote-backend.exe", "$install\resources\elevate.exe")
    if ($From -ne 'portable') { $signedFiles += $uninstaller }
    & "$PSScriptRoot/verify-windows-signature.ps1" -Path $signedFiles -Thumbprint $release.signerThumbprint
}
if ($From -eq '0.9.1') {
    node scripts/check-upgrade.cjs "$previous\PhoNote.exe" $exe
} elseif ($From -in 'clean', 'portable') {
    node scripts/check-desktop.cjs $exe
} else {
    node scripts/check-workspace.cjs $exe
}
if ($LASTEXITCODE) { throw "Installed desktop checks failed with exit code $LASTEXITCODE." }
if ($From -eq 'portable') {
    if (Get-PhoNoteEntry) { throw 'Portable build created an installation entry.' }
    Write-Host 'Portable desktop verified without installation.'
    return
}

Invoke-Setup $uninstaller
foreach ($item in @($exe, $uninstaller, "$bin\phonote-backend.exe") + $links) {
    if (Test-Path -LiteralPath $item) { throw "Uninstaller left $item" }
}
if (Get-PhoNoteEntry) { throw 'Uninstaller left a registry entry.' }
Write-Host 'Uninstalled. Application, service, registry entry and shortcuts removed.'
