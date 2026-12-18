# Requires PowerShell 7, JDK 17+, Android API 35 and Build Tools 35.0.0.
param(
    [switch]$Unsigned,
    [string]$Sdk = $env:ANDROID_HOME,
    [string]$Jdk = $env:JAVA_HOME,
    [string]$KeyStore = (Join-Path $HOME '.android\gitrun-test.jks')
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (!$Sdk -or !$Jdk) { throw 'Set ANDROID_HOME and JAVA_HOME first.' }
$env:JAVA_HOME = $Jdk
$env:Path = "$Jdk\bin;$env:Path"
$tools = Join-Path $Sdk 'build-tools\35.0.0'
$jar = Join-Path $Sdk 'platforms\android-35\android.jar'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location $root
try {
    npm.cmd run mobile
    $out = Join-Path $root 'out'
    $work = Join-Path $out ('android-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path "$work\res\drawable-nodpi","$work\classes","$work\dex" | Out-Null
    Copy-Item -LiteralPath 'src-tauri\icons\icon.png' -Destination "$work\res\drawable-nodpi\icon.png"
    & "$tools\aapt2.exe" compile --dir "$work\res" -o "$work\res.zip"
    & "$tools\aapt2.exe" link -I $jar --manifest android\AndroidManifest.xml -A "$out\assets" -o "$work\base.apk" "$work\res.zip"
    & "$Jdk\bin\javac.exe" --release 8 -encoding UTF-8 -classpath $jar -d "$work\classes" android\MainActivity.java
    & "$Jdk\bin\jar.exe" cf "$work\app.jar" -C "$work\classes" .
    & "$tools\d8.bat" --release --min-api 26 --lib $jar --output "$work\dex" "$work\app.jar"
    & "$Jdk\bin\jar.exe" uf "$work\base.apk" -C "$work\dex" classes.dex
    & "$tools\zipalign.exe" -f -p 4 "$work\base.apk" "$work\aligned.apk"
    if ($Unsigned) {
        Copy-Item -LiteralPath "$work\aligned.apk" -Destination "$out\GitRun-unsigned.apk"
        return
    }
    # Generate a project-specific local testing key. The signing material is never in the repository.
    $secretFile = "$KeyStore.pass"
    if (!(Test-Path -LiteralPath $KeyStore)) {
        if (Test-Path -LiteralPath $secretFile) { throw 'Existing password file found without keystore.' }
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($KeyStore))) | Out-Null
        $secret = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
        [IO.File]::WriteAllText($secretFile, $secret)
        & "$Jdk\bin\keytool.exe" -genkeypair -keystore $KeyStore -alias gitrun-test -keyalg RSA -keysize 3072 -validity 3650 -storepass:file $secretFile -keypass:file $secretFile -dname 'CN=GitRun Test Build'
    }
    $version = (Get-Content -LiteralPath package.json -Raw | ConvertFrom-Json).version
    $apk = Join-Path $out ("GitRun_" + $version + "_android-test.apk")
    & "$tools\apksigner.bat" sign --ks $KeyStore --ks-key-alias gitrun-test --ks-pass "file:$secretFile" --out $apk "$work\aligned.apk"
    & "$tools\apksigner.bat" verify --verbose --print-certs $apk
    & "$tools\zipalign.exe" -c 4 $apk
    & "$tools\aapt.exe" dump badging $apk | Select-String 'package:|sdkVersion|targetSdkVersion|application-label:|uses-permission|launchable-activity'
    Get-FileHash -LiteralPath $apk
} finally {
    Pop-Location
}
