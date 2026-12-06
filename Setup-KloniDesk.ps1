# Cree les raccourcis KloniDesk (Bureau + menu Demarrer). Rien a compiler : Node suffit.
$ErrorActionPreference = 'Stop'
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Node.js introuvable (node dans le PATH).' }
$sh = New-Object -ComObject WScript.Shell
$targets = @(
  (Join-Path ([Environment]::GetFolderPath('Desktop')) 'KloniDesk.lnk'),
  (Join-Path ([Environment]::GetFolderPath('Programs')) 'KloniDesk.lnk'),
  # Demarrage avec Windows (17/11) : KloniDesk se lance a l'ouverture de session
  (Join-Path ([Environment]::GetFolderPath('Startup')) 'KloniDesk.lnk')
)
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
foreach ($t in $targets) {
  $l = $sh.CreateShortcut($t)
  $l.TargetPath = "$env:WINDIR\System32\wscript.exe"
  $l.Arguments = '"' + (Join-Path $dir 'KloniDesk.vbs') + '"'
  $l.WorkingDirectory = $dir
  $l.Description = 'KloniDesk - Claude Code en fenetre lisible'
  $ico = Join-Path $dir 'klonidesk.ico'
  if (Test-Path $ico) { $l.IconLocation = "$ico,0" } elseif ($chrome) { $l.IconLocation = "$chrome,0" }
  $l.Save()
  # Meme identite que la fenetre (ShowF.KloniDesk) : epingle et fenetre ne font qu'un bouton, separe de Chrome
  & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $dir 'tools\aumid.ps1') -Lnk $t | Out-Null
  Write-Output "Raccourci : $t"
}
