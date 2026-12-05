$ErrorActionPreference = "Stop"
$InstallDir = Join-Path $env:LOCALAPPDATA "Programs\Zhare"

Get-Process -Name "zhare" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Get-AppxPackage -Name "Zhare.ShellExtension" -ErrorAction SilentlyContinue | Remove-AppxPackage -ErrorAction SilentlyContinue

reg.exe delete "HKCU\Software\Microsoft\Windows\CurrentVersion\Run" /v "Zhare" /f 2>$null | Out-Null
reg.exe delete "HKCU\Software\Classes\*\shell\Zhare" /f 2>$null | Out-Null
reg.exe delete "HKCU\Software\Classes\Directory\shell\Zhare" /f 2>$null | Out-Null

Remove-Item "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Zhare.lnk" -Force -ErrorAction SilentlyContinue
Remove-Item "$env:APPDATA\Microsoft\Windows\SendTo\Zhare.lnk" -Force -ErrorAction SilentlyContinue
Remove-Item $InstallDir -Recurse -Force -ErrorAction SilentlyContinue

Write-Host "Zhare uninstalled from Windows PC." -ForegroundColor Green
