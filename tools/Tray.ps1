param([switch]$Startup, [switch]$RemoveStartup)
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Shortcut = Join-Path ([Environment]::GetFolderPath('Startup')) 'Raha AI Bridge.lnk'
if ($RemoveStartup) { if (Test-Path -LiteralPath $Shortcut) { Remove-Item -LiteralPath $Shortcut -Force }; exit }
if ($Startup) {
  $Link = (New-Object -ComObject WScript.Shell).CreateShortcut($Shortcut)
  $Link.TargetPath = Join-Path $PSHOME 'powershell.exe'
  $Link.Arguments = '-NoProfile -STA -WindowStyle Hidden -File "' + $PSCommandPath + '"'
  $Link.WorkingDirectory = $Root
  $Link.Description = 'Start Raha AI Bridge for this Windows user'
  $Link.Save()
  if (!(Test-Path -LiteralPath $Shortcut)) { throw 'Could not save Startup shortcut' }
  exit
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$Exe = Join-Path $Root 'Raha.exe'
if (!(Test-Path $Exe)) { $Exe=Join-Path $Root 'dist\Raha.exe' }
$ArgList = '--no-browser --quiet'
if (!(Test-Path $Exe)) {
  $Exe = (Get-Command node.exe).Source
  $ArgList = 'app.mjs ' + $ArgList
}
$Proc = Start-Process -FilePath $Exe -ArgumentList $ArgList -WorkingDirectory $Root -PassThru -WindowStyle Hidden
$HomePath = if ($env:RAHA_HOME) { $env:RAHA_HOME } else { Join-Path $env:LOCALAPPDATA '.raha-ai-bridge' }
function Open-RahaPanel {
  $Path = Join-Path $HomePath 'panel.url.txt'
  if (Test-Path $Path) {
    $Url = (Get-Content -Raw -LiteralPath $Path).Trim()
    if ($Url -match '^http://127\.0\.0\.1:18764/#[\w-]+$') { Start-Process $Url }
  }
}
$Tray = New-Object System.Windows.Forms.NotifyIcon
$Tray.Icon = [System.Drawing.SystemIcons]::Application
$Tray.Text = 'Raha AI Bridge'
$Menu = New-Object System.Windows.Forms.ContextMenuStrip
$Open = $Menu.Items.Add('Open Raha')
$Open.add_Click({Open-RahaPanel})
$Tray.add_DoubleClick({Open-RahaPanel})
$Quit = $Menu.Items.Add('Quit')
$Quit.add_Click({[System.Windows.Forms.Application]::Exit()})
$Tray.ContextMenuStrip = $Menu
$Tray.Visible = $true
$Timer = New-Object System.Windows.Forms.Timer
$Timer.Interval = 2000
$Timer.add_Tick({if ($Proc.HasExited) {[System.Windows.Forms.Application]::Exit()}})
$Timer.Start()
try {[System.Windows.Forms.Application]::Run()} finally {
  $Tray.Visible = $false
  $Tray.Dispose()
  $Timer.Dispose()
  if (!$Proc.HasExited) {$Proc.Kill()}
}
