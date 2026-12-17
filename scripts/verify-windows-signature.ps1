# Signatures are checked on the final file bytes, after branding and packaging.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string[]]$Path,
    [ValidatePattern('^[0-9A-Fa-f]{40}$')][string]$Thumbprint
)
$ErrorActionPreference = 'Stop'
Import-Module "$PSHOME/Modules/Microsoft.PowerShell.Security/Microsoft.PowerShell.Security.psd1"
foreach ($file in $Path) {
    $item = Get-Item -LiteralPath $file
    $signature = Get-AuthenticodeSignature -LiteralPath $item.FullName
    if ($signature.Status -ne 'Valid' -or !$signature.SignerCertificate -or
        $signature.SignerCertificate.Subject -eq $signature.SignerCertificate.Issuer -or
        $signature.SignatureType -ne 'Authenticode') {
        throw "No valid embedded Authenticode signature on $($item.Name): $($signature.Status)"
    }
    if (!$signature.TimeStamperCertificate) { throw "Missing timestamp on $($item.Name)" }
    if ($Thumbprint -and $signature.SignerCertificate.Thumbprint -ne $Thumbprint) {
        throw "Unexpected publisher on $($item.Name)"
    }
    Write-Host "Valid timestamped signature: $($item.Name) / $($signature.SignerCertificate.Subject)"
}
