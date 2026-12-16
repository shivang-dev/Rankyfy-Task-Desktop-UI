# Installs each Windows installer on a clean machine, opens the app, installs
# again over the running app (as an update does), then uninstalls it.
$ErrorActionPreference = "Stop"
$version = (Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json).version
$bundle = "src-tauri/target/release/bundle"

function Run($file, $arguments) {
  $p = Start-Process $file -ArgumentList $arguments -PassThru
  if (-not $p.WaitForExit(180000)) { $p.Kill(); throw "$file did not finish in 3 minutes" }
  if ($p.ExitCode -ne 0) { throw "$file failed with code $($p.ExitCode)" }
}

function Find-Entry {
  Get-ItemProperty "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*", "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*" -ErrorAction SilentlyContinue |
    Where-Object { $_.PSObject.Properties["DisplayName"] -and $_.DisplayName -eq "Rankyfy Task" } | Select-Object -First 1
}

function Open-App($exe) {
  if (-not (Test-Path $exe)) { throw "The app is not at $exe" }
  $app = Start-Process $exe -PassThru
  Start-Sleep 15
  $app.Refresh()
  if ($app.HasExited) { throw "The app closed by itself with code $($app.ExitCode)" }
  if ($app.MainWindowTitle -notlike "*Rankyfy Task*") { throw "No app window, title is '$($app.MainWindowTitle)'" }
  Write-Host "  opened: $($app.MainWindowTitle)"
  $app
}

function Check-Entry {
  $entry = Find-Entry
  if (-not $entry) { throw "Not listed in Installed apps" }
  if ($entry.DisplayVersion -ne $version) { throw "Version is $($entry.DisplayVersion), expected $version" }
  Write-Host "  installed: $($entry.DisplayName) $($entry.DisplayVersion), publisher $($entry.Publisher)"
  $entry
}

Write-Host "setup.exe"
$setup = (Get-Item "$bundle/nsis/*_${version}_*-setup.exe").FullName
Run $setup "/S"
$entry = Check-Entry
$folder = $entry.InstallLocation.Trim('"')
$exe = Join-Path $folder "taskmanagement.exe"
$app = Open-App $exe
$second = Start-Process $exe -PassThru
if (-not $second.WaitForExit(20000)) { throw "A second launch opened a second copy" }
if ($app.HasExited) { throw "A second launch closed the first copy" }
Write-Host "  a second launch keeps one copy"
# Signed out, closing the window quits. (Signed in, it stays in the tray.)
$null = $app.CloseMainWindow()
if (-not $app.WaitForExit(20000)) { throw "Closing the window while signed out did not quit" }
Write-Host "  closing while signed out quits"
$app = Open-App $exe
Run $setup "/S"
Write-Host "  installed again over the running app"
Get-Process taskmanagement -ErrorAction SilentlyContinue | Stop-Process -Force
$app = Open-App $exe
$app | Stop-Process -Force
Start-Sleep 2
Run (Join-Path $folder "uninstall.exe") "/S"
# The uninstaller hands over to a copy of itself, so give it time.
for ($i = 0; $i -lt 30 -and ((Find-Entry) -or (Test-Path $exe)); $i++) { Start-Sleep 1 }
if ((Find-Entry) -or (Test-Path $exe)) { throw "setup.exe left the app behind after uninstall" }
Write-Host "  uninstalled cleanly"

Write-Host "msi"
# setup.exe remembers its folder after uninstall and the msi would reuse it.
# Forget it, so the msi runs as it would on a computer that never had the app.
Remove-Item "HKCU:\Software\Rankyfy\Rankyfy Task" -Recurse -ErrorAction SilentlyContinue
$msi = (Get-Item "$bundle/msi/*_${version}_*.msi").FullName
Run "msiexec.exe" "/i `"$msi`" /qn /norestart"
$null = Check-Entry
$exe = Join-Path $env:ProgramFiles "Rankyfy Task\taskmanagement.exe"
$app = Open-App $exe
$app | Stop-Process -Force
Start-Sleep 2
Run "msiexec.exe" "/x `"$msi`" /qn /norestart"
if ((Find-Entry) -or (Test-Path $exe)) { throw "The msi left the app behind after uninstall" }
Write-Host "  uninstalled cleanly"
