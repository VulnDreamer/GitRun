# PowerShell 7.4+. The host signing step never uploads keys or executes candidate binaries.
param(
    [Parameter(Mandatory)][ValidateSet('Sign','Publish')][string]$Mode,
    [Parameter(Mandatory)][long]$Run,
    [string]$KeyStore,
    [string]$Thumbprint,
    [string]$Sdk=$env:ANDROID_HOME
)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
$repo='VulnDreamer/GitRun'
$version=(Get-Content -Raw package.json | ConvertFrom-Json).version
$tag="v$version"
$sha=git rev-parse HEAD
$build=gh run view $Run -R $repo --json headSha,headBranch,event,conclusion,workflowName | ConvertFrom-Json
if($build.workflowName -ne 'Verify and build GitRun' -or $build.conclusion -ne 'success' -or $build.event -ne 'push' -or $build.headSha -ne $sha -or $build.headBranch -ne $tag){throw 'Expected a successful tag build at HEAD.'}
if((gh api "repos/$repo/commits/$tag" --jq '.sha') -ne $sha){throw 'Tag does not match HEAD.'}
$work=Join-Path (Get-Location) "out/release-$Run-$Mode"
$stage=Join-Path $work 'signed'
$source=Join-Path $work 'candidates'
New-Item -ItemType Directory -Path $stage,$source -Force | Out-Null
gh run download $Run -R $repo -n gitrun-candidates -D $source
gh run download $Run -R $repo -n linux-candidates -D $source
if((Get-Content "$source/linux-commit.txt" -Raw).Trim() -ne $sha){throw "Wrong Linux artifact"}
if((Get-Content "$source/commit.txt" -Raw).Trim() -ne $sha){throw 'Wrong artifact'}
$base="GitRun_$($version)_x64"
$exe="$base-setup.exe"
$msix="$base.msix"
$cer="$base.cer"
$apk="GitRun_$($version)_android-test.apk"
$linuxFiles=@("GitRun_$($version)_x86_64.AppImage","GitRun_$($version)_amd64.deb")
$files=@($exe,$msix,$cer,$apk)+$linuxFiles
$tools=Join-Path $Sdk 'build-tools\35.0.0'
if($Mode -eq 'Sign'){
    if (!$KeyStore -or $Thumbprint -notmatch '^[0-9a-f]{40}$'){throw 'Supply a local keystore and certificate thumbprint.'}
    $cert=Get-Item -LiteralPath "Cert:\CurrentUser\My\$Thumbprint"
    if(!$cert.HasPrivateKey -or $cert.Subject -ne 'CN=VulnDreamer GitRun Test'){throw 'Wrong publisher'}
    foreach($f in $linuxFiles){ Copy-Item -LiteralPath "$source/$f" -Destination $stage }
    Copy-Item -LiteralPath "$source/$exe" -Destination $stage
    Copy-Item -LiteralPath "$source/$base-unsigned.msix" -Destination "$stage/$msix"
    $kits=Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Windows Kits\10\bin'
    $sign=Get-ChildItem "$kits\*\x64\signtool.exe" | Sort-Object FullName -Descending | Select-Object -First 1
    & $sign.FullName sign /fd SHA256 /s My /sha1 $Thumbprint "$stage/$msix"
    [IO.File]::WriteAllBytes("$stage/$cer",$cert.Export([Security.Cryptography.X509Certificates.X509ContentType]::Cert))
    & "$tools\apksigner.bat" sign --ks $KeyStore --ks-key-alias gitrun-test --ks-pass "file:$KeyStore.pass" --v4-signing-enabled false --out "$stage/$apk" "$source/GitRun-unsigned.apk"
    $files | ForEach-Object { (Get-FileHash "$stage/$_").Hash.ToLowerInvariant()+"  $_" } | Set-Content "$stage/SHA256SUMS.txt" -Encoding ascii
} else {
    if($env:GITHUB_REF -ne "refs/heads/main"){throw 'Only main can publish.'}
    $draft=gh release view $tag -R $repo --json assets,isDraft,targetCommitish | ConvertFrom-Json
    if(!$draft.isDraft -or $draft.targetCommitish -ne $sha -or (Compare-Object ($files+'SHA256SUMS.txt') $draft.assets.name)){throw 'Unexpected draft contents'}
    foreach($asset in $draft.assets){
        $id=($asset.apiUrl -split '/')[-1]
        if($id -notmatch '^\d+$'){throw 'Bad asset ID'}
        gh api "repos/$repo/releases/assets/$id" -H 'Accept: application/octet-stream' > (Join-Path $stage $asset.name)
    }
}

# Check file integrity, signing identities and correspondence with this tag's unsigned artifacts.
foreach($name in $files){
    $expected=(Get-FileHash "$stage/$name").Hash.ToLowerInvariant()+"  $name"
    if(!(Get-Content "$stage/SHA256SUMS.txt").Contains($expected)){throw "Checksum mismatch $name"}
}
foreach($f in $linuxFiles){if((Get-FileHash "$stage/$f").Hash -ne (Get-FileHash "$source/$f").Hash){throw "Linux candidate mismatch: $f"}}
if((Get-FileHash "$stage/$exe").Hash -ne (Get-FileHash "$source/$exe").Hash){throw 'NSIS mismatch'}
if((Get-FileHash "$stage/$cer").Hash -ne '13e62153b212c066f97423f2d8f0f4c8062107bba53d727067db51df67c8f0f2'){throw 'Unrecognized MSIX certificate'}
$signer=& "$tools\apksigner.bat" verify --print-certs "$stage/$apk"
if(($signer -join ' ') -notmatch '2a4432074a72fdc89c9f70cef83787fb204205b9b666f6642bd0b3e3c57ce9bf'){throw 'APK signature changed'}
& "$tools\zipalign.exe" -c 4 "$stage/$apk"
Add-Type -AssemblyName System.Security.Cryptography.Pkcs
function Read-PackageEntry($zip,$name){
    $inputStream=$zip.GetEntry($name).Open()
    $buffer=[IO.MemoryStream]::new()
    try{$inputStream.CopyTo($buffer);return ,$buffer.ToArray()}finally{$inputStream.Dispose();$buffer.Dispose()}
}
function Compare-PackagePayload($from,$to,[string]$skip){
    $a=[IO.Compression.ZipFile]::OpenRead($from)
    $b=[IO.Compression.ZipFile]::OpenRead($to)
    try{
        $names=@($a.Entries.FullName | Where-Object {$_ -notmatch $skip})
        if(Compare-Object $names @($b.Entries.FullName|Where-Object {$_ -notmatch $skip})){throw 'Unexpected package file list'}
        foreach($name in $names){
            $before=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData((Read-PackageEntry $a $name)))
            $after=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData((Read-PackageEntry $b $name)))
            if($before -ne $after){throw "Payload mismatch $name"}
        }
    }finally{$a.Dispose();$b.Dispose()}
}
Compare-PackagePayload "$source/GitRun-unsigned.apk" "$stage/$apk" '^META-INF/'
Compare-PackagePayload "$source/$base-unsigned.msix" "$stage/$msix" '^(\[Content_Types\]\.xml|AppxSignature\.p7x|AppxMetadata/CodeIntegrity\.cat)$'
$zip=[IO.Compression.ZipFile]::OpenRead("$stage/$msix")
try{
    $blob=Read-PackageEntry $zip 'AppxSignature.p7x'
    $cms=[Security.Cryptography.Pkcs.SignedCms]::new()
    $cms.Decode([byte[]]$blob[4..($blob.Length-1)])
    $cms.CheckSignature($true)
    if($cms.SignerInfos.Count -ne 1 -or $cms.SignerInfos[0].Certificate.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256) -ne (Get-FileHash "$stage/$cer").Hash){throw 'Wrong MSIX signer'}
    foreach($item in @{'AXBM'='AppxBlockMap.xml';'AXCT'='[Content_Types].xml';'AXCI'='AppxMetadata/CodeIntegrity.cat'}.GetEnumerator()){
        $key=[Convert]::ToHexString([Text.Encoding]::ASCII.GetBytes($item.Key))
        $digest=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData((Read-PackageEntry $zip $item.Value)))
        if(![Convert]::ToHexString($cms.ContentInfo.Content).Contains($key+$digest)){throw "Invalid signed entry $($item.Value)"}
    }
}finally{$zip.Dispose()}
Get-Content "$stage/SHA256SUMS.txt"
if($Mode -eq 'Sign'){
    $paths=($files+'SHA256SUMS.txt')|ForEach-Object { Join-Path $stage $_ }
    gh release create $tag @paths -R $repo --verify-tag --draft --target $sha --title "GitRun $tag" --notes-file docs/RELEASE.md
    gh workflow run publish.yml -R $repo --ref main -f "build=$Run"
}else{
    $again=gh release view $tag -R $repo --json assets,isDraft |ConvertFrom-Json
    if(!$again.isDraft -or (Compare-Object $draft.assets.digest $again.assets.digest)){throw 'Draft changed during validation'}
    gh release edit $tag -R $repo --draft=false --latest --notes-file docs/RELEASE.md
}
