#Requires -Version 5.1
$ErrorActionPreference = "Stop"

$ProjectDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$InstallDir = Join-Path $env:LOCALAPPDATA "Programs\Zhare"
$DstExe     = Join-Path $InstallDir "zhare.exe"
$IconsDir   = Join-Path $ProjectDir "src-tauri\icons"
$ExtDir     = Join-Path $ProjectDir "win-shell-ext"

Write-Host "=== [Windows PC] 1. Checking toolchains ===" -ForegroundColor Cyan
foreach ($tool in @("cargo", "rustc")) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
    throw "Missing required tool '$tool'. Install Rust from https://rustup.rs first."
  }
}

$useBun = [bool](Get-Command "bun" -ErrorAction SilentlyContinue)
if (-not $useBun -and -not (Get-Command "npm" -ErrorAction SilentlyContinue)) {
  throw "Missing Bun or Node.js/npm. Install Bun (https://bun.sh) or Node.js (https://nodejs.org) first."
}

Write-Host "=== [Windows PC] 2. Building Zhare desktop app ===" -ForegroundColor Cyan
Push-Location $ProjectDir
try {
  if ($useBun) {
    bun install
    if ($LASTEXITCODE -ne 0) { throw "bun install failed" }
    bun run tauri build --no-bundle
    if ($LASTEXITCODE -ne 0) { throw "tauri build failed" }
  } else {
    npm install
    if ($LASTEXITCODE -ne 0) { throw "npm install failed" }
    npx tauri build --no-bundle
    if ($LASTEXITCODE -ne 0) { throw "tauri build failed" }
  }
} finally {
  Pop-Location
}

Write-Host "=== [Windows PC] 3. Installing Zhare to $InstallDir ===" -ForegroundColor Cyan
Get-Process -Name "zhare" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 400
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

$BuiltExe = Join-Path $ProjectDir "src-tauri\target\release\zhare.exe"
Copy-Item -Force $BuiltExe $DstExe

# Shortcuts: Start Menu, SendTo, Background Launcher
$wsh = New-Object -ComObject WScript.Shell
foreach ($lnk in @(
  @{ Path = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Zhare.lnk"; Args = ""; Desc = "Zhare - Fast local AirDrop for PC & Mac" },
  @{ Path = "$env:APPDATA\Microsoft\Windows\SendTo\Zhare.lnk"; Args = ""; Desc = "Send with Zhare" },
  @{ Path = "$InstallDir\Zhare-Background.lnk"; Args = "--hidden"; Desc = "Zhare Background Tray" }
)) {
  $sc = $wsh.CreateShortcut($lnk.Path)
  $sc.TargetPath = $DstExe
  $sc.Arguments = $lnk.Args
  $sc.WorkingDirectory = $InstallDir
  $sc.Description = $lnk.Desc
  $sc.Save()
}

# Classic right-click fallback (HKCU, no Admin needed)
reg.exe add "HKCU\Software\Classes\*\shell\Zhare" /ve /d "Send with Zhare" /f | Out-Null
reg.exe add "HKCU\Software\Classes\*\shell\Zhare" /v "Icon" /d "`"$DstExe`",0" /f | Out-Null
reg.exe add "HKCU\Software\Classes\*\shell\Zhare\command" /ve /d "`"$DstExe`" `"%1`"" /f | Out-Null
reg.exe add "HKCU\Software\Classes\Directory\shell\Zhare" /ve /d "Send with Zhare" /f | Out-Null
reg.exe add "HKCU\Software\Classes\Directory\shell\Zhare" /v "Icon" /d "`"$DstExe`",0" /f | Out-Null
reg.exe add "HKCU\Software\Classes\Directory\shell\Zhare\command" /ve /d "`"$DstExe`" `"%1`"" /f | Out-Null

# Silent auto-start on Windows login
reg.exe add "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "Zhare" /t REG_SZ /d "`"$DstExe`" --hidden" /f | Out-Null

Write-Host "=== [Windows PC] 4. Building Windows 11 App Extension (Send with Zhare) ===" -ForegroundColor Cyan
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$vcvars = $null
if (Test-Path $vswhere) {
  $vsPath = & $vswhere -latest -products * -property installationPath
  if ($vsPath) {
    $cand = Join-Path $vsPath "VC\Auxiliary\Build\vcvars64.bat"
    if (Test-Path $cand) { $vcvars = $cand }
  }
}

$makeappx = Get-ChildItem "C:\Program Files (x86)\Windows Kits\10\bin" -Recurse -Filter "makeappx.exe" -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -like "*\x64\*" } | Sort-Object FullName | Select-Object -Last 1 -ExpandProperty FullName
$signtool = Get-ChildItem "C:\Program Files (x86)\Windows Kits\10\bin" -Recurse -Filter "signtool.exe" -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -like "*\x64\*" } | Sort-Object FullName | Select-Object -Last 1 -ExpandProperty FullName

$builtShellExt = $false
if ($vcvars -and $makeappx -and $signtool) {
  $buildBat = @"
@echo off
call "$vcvars" >nul
cd /d "$ExtDir"
cl.exe /nologo /O2 /MT /LD /EHsc /W3 ZhareShellExt.cpp ZhareShellExt.def /Fe:ZhareShellExt.dll /link ole32.lib shell32.lib shlwapi.lib user32.lib winhttp.lib
"@
  $batPath = Join-Path $ExtDir "build.bat"
  [System.IO.File]::WriteAllText($batPath, $buildBat)
  cmd.exe /c "`"$batPath`""
  if ($LASTEXITCODE -eq 0) {
    $cert = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Subject -eq "CN=ZhareLocal" } | Select-Object -First 1
    if (-not $cert) {
      $cert = New-SelfSignedCertificate `
        -Type Custom `
        -Subject "CN=ZhareLocal" `
        -KeyUsage DigitalSignature `
        -FriendlyName "Zhare Shell Extension Local Cert" `
        -CertStoreLocation "Cert:\CurrentUser\My" `
        -TextExtension @("2.5.29.37={text}1.3.6.1.5.5.7.3.3", "2.5.29.19={text}") `
        -NotAfter (Get-Date).AddYears(10)
    }
    $cerPath = Join-Path $InstallDir "ZhareLocal.cer"
    Export-Certificate -Cert $cert -FilePath $cerPath -Force | Out-Null

    & $signtool sign /fd SHA256 /sha1 $cert.Thumbprint (Join-Path $ExtDir "ZhareShellExt.dll") | Out-Null

    $dstDll = Join-Path $InstallDir "ZhareShellExt.dll"
    $oldDll = Join-Path $InstallDir "ZhareShellExt.dll.old"
    Remove-Item $oldDll -Force -ErrorAction SilentlyContinue
    if (Test-Path $dstDll) { try { Move-Item $dstDll $oldDll -Force -ErrorAction Stop } catch {} }
    Copy-Item -Force (Join-Path $ExtDir "ZhareShellExt.dll") $dstDll
    Remove-Item $oldDll -Force -ErrorAction SilentlyContinue

    foreach ($png in @("StoreLogo.png", "Square44x44Logo.png", "Square150x150Logo.png")) {
      Copy-Item -Force (Join-Path $IconsDir $png) (Join-Path $ExtDir "pkg\$png")
    }
    $msixPath = Join-Path $InstallDir "ZhareShellExt.msix"
    & $makeappx pack /d (Join-Path $ExtDir "pkg") /p $msixPath /nv /o | Out-Null
    & $signtool sign /fd SHA256 /sha1 $cert.Thumbprint $msixPath | Out-Null

    # Write portable elevated registration script for current user
    $regScript = Join-Path $InstallDir "register-windows-admin.ps1"
    $regBody = @"
`$ErrorActionPreference = "Stop"
`$dir  = "$InstallDir"
`$cer  = "`$dir\ZhareLocal.cer"
`$msix = "`$dir\ZhareShellExt.msix"
`$exe  = "`$dir\zhare.exe"
Import-Certificate -FilePath `$cer -CertStoreLocation "Cert:\LocalMachine\Root" | Out-Null
Import-Certificate -FilePath `$cer -CertStoreLocation "Cert:\LocalMachine\TrustedPeople" | Out-Null
if (-not (Get-NetFirewallRule -DisplayName "Zhare" -ErrorAction SilentlyContinue)) {
  New-NetFirewallRule -DisplayName "Zhare" -Direction Inbound -Program `$exe -Action Allow -Profile Private | Out-Null
}
Get-AppxPackage -Name "Zhare.ShellExtension" -ErrorAction SilentlyContinue | Remove-AppxPackage -ErrorAction SilentlyContinue
Add-AppxPackage -Path `$msix -ExternalLocation `$dir
Write-Host "Zhare Windows 11 App extension & Firewall registered!" -ForegroundColor Green
Start-Sleep -Seconds 2
"@
    [System.IO.File]::WriteAllText($regScript, $regBody)
    $builtShellExt = $true
  }
} else {
  Write-Host "Skipping Windows 11 Sparse MSIX build (Visual Studio Build Tools / Windows SDK not found)." -ForegroundColor Yellow
}

Write-Host "=== [Windows PC] 5. Launching Zhare silently in System Tray ===" -ForegroundColor Cyan
explorer.exe (Join-Path $InstallDir "Zhare-Background.lnk")

Write-Host ""
Write-Host "Zhare installed to: $DstExe" -ForegroundColor Green
if ($builtShellExt) {
  Write-Host ""
  Write-Host "One-time Admin step (trust local cert + Windows Firewall + Windows 11 App extensions):" -ForegroundColor Yellow
  Write-Host "  Start-Process powershell -Verb RunAs -ArgumentList '-ExecutionPolicy Bypass -File `"$InstallDir\register-windows-admin.ps1`"'" -ForegroundColor White
}
