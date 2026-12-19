# Local diagnostics only. Use SHA256SUMS.txt from the Release for distributed assets.
# PowerShell 7 on Windows. This script does not install a certificate or change trust.
[CmdletBinding(DefaultParameterSetName='Signed')]
param(
    [Parameter(Mandatory,ParameterSetName='Signed')]
    [ValidatePattern('^[A-Fa-f0-9]{40}$')][string]$Thumbprint,
    [Parameter(Mandatory,ParameterSetName='Unsigned')][switch]$Unsigned,
    [string]$WindowsSdkBin,
    [string]$OutputDirectory
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$repo = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $repo 'src-tauri\target\release\gitrun.exe'
if (!(Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Run npm run build first.' }
if (!$WindowsSdkBin) {
    $kits = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Windows Kits\10\bin'
    $sdk = Get-ChildItem -LiteralPath $kits -Directory |
        Where-Object { $_.Name -match '^\d+\.\d+\.\d+\.\d+$' -and
            (Test-Path -LiteralPath (Join-Path $_.FullName 'x64\makeappx.exe')) -and
            (Test-Path -LiteralPath (Join-Path $_.FullName 'x64\signtool.exe')) } |
        Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
    if (!$sdk) { throw 'Install the Windows SDK with MakeAppx and SignTool.' }
    $WindowsSdkBin = Join-Path $sdk.FullName 'x64'
}
$publisher = 'CN=VulnDreamer GitRun Test'
if (!$Unsigned) {
    $cert = Get-Item -LiteralPath "Cert:\CurrentUser\My\$Thumbprint"
    if (!$cert.HasPrivateKey -or $cert.NotAfter -lt (Get-Date) -or $cert.NotBefore -gt (Get-Date)) {
        throw 'A valid code signing certificate with a private key is required.'
    }
    $publisher = [Security.SecurityElement]::Escape($cert.Subject)
}
$version = (Get-Content -LiteralPath (Join-Path $repo 'src-tauri\tauri.conf.json') -Raw | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a three-part application version.' }
$stream = [IO.BinaryReader]::new([IO.File]::OpenRead($exe))
try {
    $stream.BaseStream.Position = 60
    $stream.BaseStream.Position = $stream.ReadInt32()
    if ($stream.ReadUInt32() -ne 0x4550 -or $stream.ReadUInt16() -ne 0x8664) { throw 'Expected an x64 Windows binary.' }
} finally { $stream.Dispose() }

if (!$OutputDirectory) { $OutputDirectory = Join-Path $repo 'out\msix' }
$OutputDirectory = [IO.Directory]::CreateDirectory($OutputDirectory).FullName
$work = Join-Path $OutputDirectory ('work-' + [Guid]::NewGuid().ToString('N'))
$stage = Join-Path $work 'package'
$assets = [IO.Directory]::CreateDirectory((Join-Path $stage 'Assets')).FullName
Copy-Item -LiteralPath $exe -Destination (Join-Path $stage 'gitrun.exe')
Copy-Item -LiteralPath (Join-Path $repo 'LICENSE') -Destination (Join-Path $stage 'LICENSE.txt')
Add-Type -AssemblyName System.Drawing
$icon = [Drawing.Image]::FromFile((Join-Path $repo 'src-tauri\icons\icon.png'))
try {
    foreach ($side in @(44, 50, 150)) {
        $bitmap = [Drawing.Bitmap]::new($side, $side, [Drawing.Imaging.PixelFormat]::Format32bppArgb)
        $graphics = [Drawing.Graphics]::FromImage($bitmap)
        try {
            $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.PixelOffsetMode = [Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $graphics.DrawImage($icon, 0, 0, $side, $side)
            $bitmap.Save((Join-Path $assets "Logo$side.png"), [Drawing.Imaging.ImageFormat]::Png)
        } finally { $graphics.Dispose(); $bitmap.Dispose() }
    }
} finally { $icon.Dispose() }

$manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10"
    xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10"
    xmlns:uap10="http://schemas.microsoft.com/appx/manifest/uap/windows10/10"
    xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"
    IgnorableNamespaces="uap uap10 rescap">
  <Identity Name="VulnDreamer.GitRun" Publisher="$publisher" Version="$version.0" ProcessorArchitecture="x64"/>
  <Properties>
    <DisplayName>GitRun</DisplayName>
    <PublisherDisplayName>VulnDreamer</PublisherDisplayName>
    <Logo>Assets\Logo50.png</Logo>
  </Properties>
  <Dependencies>
    <TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.19041.0" MaxVersionTested="10.0.26100.0"/>
  </Dependencies>
  <Resources><Resource Language="zh-CN"/><Resource Language="en-US"/></Resources>
  <Applications>
    <Application Id="GitRun" Executable="gitrun.exe" uap10:RuntimeBehavior="packagedClassicApp" uap10:TrustLevel="mediumIL">
      <uap:VisualElements DisplayName="GitRun" Description="Review and run local Docker Compose projects"
          BackgroundColor="transparent" Square44x44Logo="Assets\Logo44.png" Square150x150Logo="Assets\Logo150.png"/>
    </Application>
  </Applications>
  <Capabilities><rescap:Capability Name="runFullTrust"/></Capabilities>
</Package>
"@
[IO.File]::WriteAllText((Join-Path $stage 'AppxManifest.xml'), $manifest, [Text.UTF8Encoding]::new($false))
$base = "GitRun_" + $version + "_x64"
if ($Unsigned) { $base += '-unsigned' }
$file = Join-Path $work "$base.msix"
& (Join-Path $WindowsSdkBin 'makeappx.exe') pack /h SHA256 /d $stage /p $file
if ($LASTEXITCODE) { throw 'MakeAppx packaging failed.' }
if (!$Unsigned) {
    & (Join-Path $WindowsSdkBin 'signtool.exe') sign /fd SHA256 /s My /sha1 $Thumbprint /v $file
    if ($LASTEXITCODE) { throw 'SignTool signing failed.' }
}
$unpacked = Join-Path $work 'unpacked'
& (Join-Path $WindowsSdkBin 'makeappx.exe') unpack /p $file /d $unpacked
if ($LASTEXITCODE) { throw 'MakeAppx validation failed.' }
foreach ($entry in Get-ChildItem -LiteralPath $stage -Recurse -File) {
    $other = Join-Path $unpacked ([IO.Path]::GetRelativePath($stage, $entry.FullName))
    if ((Get-FileHash -LiteralPath $entry.FullName).Hash -ne (Get-FileHash -LiteralPath $other).Hash) {
        throw "Unpacked file mismatch: $other"
    }
}
$deliverables = @($file)
if (!$Unsigned) {
    $public = Join-Path $work "$base.cer"
    [IO.File]::WriteAllBytes($public, $cert.Export([Security.Cryptography.X509Certificates.X509ContentType]::Cert))
    $deliverables += $public
}
$sum = Join-Path $work "$base-MSIX-SHA256.txt"
$deliverables | ForEach-Object {
    (Get-FileHash -LiteralPath $_ -Algorithm SHA256).Hash.ToLowerInvariant() + '  ' + [IO.Path]::GetFileName($_)
} | Set-Content -LiteralPath $sum -Encoding ascii
Copy-Item -LiteralPath ($deliverables + $sum) -Destination $OutputDirectory -Force
Write-Host "Local MSIX checks only. Use Release SHA256SUMS.txt for downloads."
Get-Content -LiteralPath $sum
