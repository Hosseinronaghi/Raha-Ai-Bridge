# Downloads and verifies an official release into a new folder. Never runs the downloaded executable.
param([string]$Destination = [Environment]::GetFolderPath('MyDocuments'))
$ErrorActionPreference = 'Stop'
$Installed = [version](Get-Content (Join-Path (Split-Path -Parent $PSScriptRoot) 'package.json') -Raw | ConvertFrom-Json).version
$Repo = 'Hosseinronaghi/Raha-Ai-Bridge'
$Release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ 'User-Agent' = 'Raha-AI-Bridge' }
$Tag = $Release.tag_name
if ($Tag -cnotmatch '^v(\d+\.\d+\.\d+)$') { throw 'Unexpected release tag' }
$Version = $Matches[1]
if ([version]$Version -le $Installed) { Write-Host 'Already up to date.'; exit 0 }
$Name = "Raha-AI-Bridge-$Version-Windows-x64"
$Asset = @($Release.assets | Where-Object { $_.name -ceq "$Name.zip" })
if ($Asset.Count -ne 1 -or $Asset[0].digest -notmatch '^sha256:[a-fA-F0-9]{64}$') { throw 'Missing release or SHA-256 digest' }
$Target = Join-Path $Destination $Name
if (Test-Path -LiteralPath $Target) { throw 'Target already exists. Choose another folder.' }
$Tmp = Join-Path $Destination ("Raha-" + [Guid]::NewGuid().ToString())
New-Item -ItemType Directory -Path $Tmp | Out-Null
try {
  $Zip = Join-Path $Tmp 'kit.zip'
  Invoke-WebRequest -UseBasicParsing -Uri "https://github.com/$Repo/releases/download/$Tag/$Name.zip" -OutFile $Zip
  if ("sha256:" + (Get-FileHash -Algorithm SHA256 -LiteralPath $Zip).Hash -ne $Asset[0].digest) { throw 'Checksum mismatch' }
  Expand-Archive -LiteralPath $Zip -DestinationPath $Tmp
  $Kit = Join-Path $Tmp $Name
  if (!(Test-Path -LiteralPath (Join-Path $Kit 'Raha.exe'))) { throw 'Missing Windows application' }
  if (Test-Path -LiteralPath $Target) { throw 'Destination now exists' }
  [IO.Directory]::Move($Kit, $Target)
  Write-Host "Verified release in $Target. Back up your data, close Raha, start the new copy and refresh the Startup shortcut."
} finally {
  Remove-Item -Recurse -Force -LiteralPath $Tmp
}
