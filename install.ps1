# KloniDesk one-line installer for Windows (zero npm packages).
# Usage (remote): irm https://raw.githubusercontent.com/showf68/klonidesk/main/install.ps1 | iex
# Usage (local):  powershell -ExecutionPolicy Bypass -File install.ps1
$ErrorActionPreference = 'Stop'

$RepoUrl = 'https://github.com/showf68/klonidesk.git'
$ZipUrl  = 'https://github.com/showf68/klonidesk/archive/refs/heads/main.zip'
$InstallDir = Join-Path $env:LOCALAPPDATA 'KloniDesk\app'

# 1. Check Node.js 22+
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host 'Node.js 22+ is required.' -ForegroundColor Yellow
  Write-Host 'Install it from https://nodejs.org or run: winget install OpenJS.NodeJS.LTS'
  throw 'Node.js not found in PATH.'
}
$nodeVer = (& node -v).Trim()
$major = [int]($nodeVer -replace '^v(\d+)\..*$', '$1')
if ($major -lt 22) {
  throw "Node.js 22+ is required (found $nodeVer). Update from https://nodejs.org."
}

# 2. Detect local repo or download into %LOCALAPPDATA%\KloniDesk\app
$scriptRoot = if ($PSScriptRoot) { $PSScriptRoot } else { '' }
if ($scriptRoot -and (Test-Path (Join-Path $scriptRoot 'kloni.js'))) {
  $AppDir = $scriptRoot
  Write-Host "Using local KloniDesk folder: $AppDir" -ForegroundColor Cyan
} else {
  $AppDir = $InstallDir
  $parent = Split-Path -Parent $AppDir
  if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
  $gitCmd = Get-Command git -ErrorAction SilentlyContinue
  if ($gitCmd) {
    if (Test-Path (Join-Path $AppDir '.git')) {
      Write-Host "Updating KloniDesk in $AppDir..." -ForegroundColor Cyan
      & git -C $AppDir pull --ff-only -q
    } else {
      if (Test-Path $AppDir) { Remove-Item -Recurse -Force $AppDir }
      Write-Host "Cloning KloniDesk into $AppDir..." -ForegroundColor Cyan
      & git clone --depth 1 -q $RepoUrl $AppDir
    }
  } else {
    Write-Host "Downloading KloniDesk into $AppDir..." -ForegroundColor Cyan
    $tmpZip = Join-Path $env:TEMP 'klonidesk-main.zip'
    $tmpExt = Join-Path $env:TEMP 'klonidesk-extract'
    if (Test-Path $tmpExt) { Remove-Item -Recurse -Force $tmpExt }
    Invoke-WebRequest -Uri $ZipUrl -OutFile $tmpZip -UseBasicParsing
    Expand-Archive -Path $tmpZip -DestinationPath $tmpExt -Force
    $inner = Get-ChildItem -Path $tmpExt -Directory | Select-Object -First 1
    if (-not $inner) { throw 'Download archive is empty.' }
    if (Test-Path $AppDir) { Remove-Item -Recurse -Force $AppDir }
    Move-Item -Path $inner.FullName -Destination $AppDir
    Remove-Item -Force $tmpZip -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force $tmpExt -ErrorAction SilentlyContinue
  }
}

# 3. Create Desktop & Start Menu shortcuts (no console window)
$sh = New-Object -ComObject WScript.Shell
$chrome = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
$desk = [Environment]::GetFolderPath('Desktop')
if (-not $desk -and $env:USERPROFILE) { $desk = Join-Path $env:USERPROFILE 'Desktop' }
$prog = [Environment]::GetFolderPath('Programs')
if (-not $prog -and $env:APPDATA) { $prog = Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs' }
$shortcuts = @()
if ($desk -and (Test-Path $desk)) { $shortcuts += (Join-Path $desk 'KloniDesk.lnk') }
if ($prog -and (Test-Path $prog)) { $shortcuts += (Join-Path $prog 'KloniDesk.lnk') }
foreach ($t in $shortcuts) {
  $l = $sh.CreateShortcut($t)
  $l.TargetPath = "$env:WINDIR\System32\wscript.exe"
  $l.Arguments = '"' + (Join-Path $AppDir 'KloniDesk.vbs') + '"'
  $l.WorkingDirectory = $AppDir
  $l.Description = 'KloniDesk - Local workspace for Claude Code, Codex & Gemini'
  $ico = Join-Path $AppDir 'klonidesk.ico'
  if (Test-Path $ico) { $l.IconLocation = "$ico,0" } elseif ($chrome) { $l.IconLocation = "$chrome,0" }
  $l.Save()
  $aumid = Join-Path $AppDir 'tools\aumid.ps1'
  if (Test-Path $aumid) {
    try { & powershell -NoProfile -ExecutionPolicy Bypass -File $aumid -Lnk $t | Out-Null } catch { }
  }
}

Write-Host ''
Write-Host "KloniDesk installed in: $AppDir" -ForegroundColor Green
Write-Host "Chrome extension folder: $(Join-Path $AppDir 'extension')" -ForegroundColor Cyan
Write-Host '  -> Open chrome://extensions, enable Developer mode, click "Load unpacked" and pick the folder above.'
Write-Host ''
Write-Host 'Starting KloniDesk...' -ForegroundColor Green
Start-Process "$env:WINDIR\System32\wscript.exe" -ArgumentList ('"' + (Join-Path $AppDir 'KloniDesk.vbs') + '"')
