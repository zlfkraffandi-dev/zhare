$ErrorActionPreference = "Continue"
$InstallDir = Join-Path $env:LOCALAPPDATA "Programs\Zhare"

Get-Process -Name "zhare" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Get-AppxPackage -Name "Zhare.ShellExtension" -ErrorAction SilentlyContinue | Remove-AppxPackage -ErrorAction SilentlyContinue

Remove-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'Zhare' -ErrorAction SilentlyContinue
Remove-Item -LiteralPath 'HKCU:\Software\Classes\*\shell\Zhare', 'HKCU:\Software\Classes\Directory\shell\Zhare' -Recurse -Force -ErrorAction SilentlyContinue

Remove-Item "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Zhare.lnk" -Force -ErrorAction SilentlyContinue
Remove-Item "$env:APPDATA\Microsoft\Windows\SendTo\Zhare.lnk" -Force -ErrorAction SilentlyContinue

# Machine-wide bits from the admin step: firewall rule + trusted local cert (needs one UAC "Yes").
$needsAdmin = [bool](Get-NetFirewallRule -DisplayName "Zhare" -ErrorAction SilentlyContinue) -or
  [bool](Get-ChildItem Cert:\LocalMachine\Root, Cert:\LocalMachine\TrustedPeople -ErrorAction SilentlyContinue | Where-Object { $_.Subject -eq 'CN=ZhareLocal' })
if ($needsAdmin) {
  $cmd = "Remove-NetFirewallRule -DisplayName Zhare -ErrorAction SilentlyContinue; " +
         "Get-ChildItem Cert:\LocalMachine\Root, Cert:\LocalMachine\TrustedPeople | Where-Object { `$_.Subject -eq 'CN=ZhareLocal' } | Remove-Item -ErrorAction SilentlyContinue"
  try {
    Start-Process powershell.exe -Verb RunAs -Wait -ArgumentList "-NoProfile -ExecutionPolicy Bypass -EncodedCommand $([Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($cmd)))"
  } catch {
    Write-Host "Skipped firewall/certificate cleanup (Admin prompt declined)." -ForegroundColor Yellow
  }
}
Get-ChildItem Cert:\CurrentUser\My -ErrorAction SilentlyContinue | Where-Object { $_.Subject -eq 'CN=ZhareLocal' } | Remove-Item -ErrorAction SilentlyContinue

# Explorer's COM surrogate may still hold the shell-extension DLL; a loaded DLL can be moved, not deleted.
$dll = Join-Path $InstallDir "ZhareShellExt.dll"
if (Test-Path $dll) {
  try { Move-Item $dll (Join-Path $env:TEMP ("ZhareShellExt." + [guid]::NewGuid() + ".dll")) -Force -ErrorAction Stop } catch {}
}
Remove-Item $InstallDir -Recurse -Force -ErrorAction SilentlyContinue

Write-Host "Zhare uninstalled from Windows PC." -ForegroundColor Green
