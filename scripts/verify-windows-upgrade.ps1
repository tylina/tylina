param([Parameter(Mandatory=$true)][ValidateSet('currentuser','allusers')][string] $Scope)
$ErrorActionPreference='Stop'
if($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ARCH -ne 'X64') { throw 'Disposable hosted Windows x64 runner only' }
$profile=Join-Path $env:APPDATA 'Tylina'
if (Test-Path -LiteralPath $profile) { throw 'Unexpected preexisting Tylina user data' }
$hive=if($Scope -eq 'currentuser') {'HKCU:\Software'} else {'HKLM:\Software'}
$reg=Join-Path $hive 'Microsoft\Windows\CurrentVersion\Uninstall'
$programs=[Environment]::GetFolderPath($(if($Scope -eq 'currentuser') {'Programs'} else {'CommonPrograms'}))
function Get-Registration {
  if(Test-Path -LiteralPath $reg) { Get-ChildItem -LiteralPath $reg | Get-ItemProperty | Where-Object { $_.DisplayName -match '^Tylina(?:$| )' } }
}
function Get-Install([string] $Version) {
  $entries=@(Get-Registration)
  if($entries.Count -ne 1 -or $entries[0].DisplayVersion -notlike "$Version*") { throw "Unexpected $Scope installation registration for $Version" }
  $guid=$entries[0].PSChildName
  if($guid -notmatch '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$') { throw 'Invalid app installation key' }
  $location=(Get-ItemProperty -LiteralPath (Join-Path $hive $guid) -Name InstallLocation).InstallLocation
  $path=(Resolve-Path -LiteralPath $location.Trim('"')).Path
  $expected=if($Scope -eq 'currentuser') {$env:LOCALAPPDATA} else {$env:ProgramFiles}
  $prefix=(Resolve-Path -LiteralPath $expected).Path.TrimEnd('\')+'\'
  if(-not $path.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)) { throw "Unexpected install scope: $Scope" }
  $target=(Get-Item -LiteralPath (Join-Path $path 'Tylina.exe')).FullName
  $shortcuts=@(Get-ChildItem -LiteralPath $programs -Filter 'Tylina.lnk' -File -Recurse)
  if($shortcuts.Count -ne 1) { throw 'Missing or ambiguous Start shortcut' }
  $shell=New-Object -ComObject WScript.Shell
  $shortcut=$shell.CreateShortcut($shortcuts[0].FullName)
  if((Get-Item -LiteralPath $shortcut.TargetPath).FullName -ne $target -or $shortcut.Arguments) { throw 'Start shortcut target mismatch' }
  return @{ path=$path; target=$target; guid=$guid; shortcut=$shortcuts[0].FullName }
}
function Install-Exact([string] $Version,[string] $Sha) {
  $file=Join-Path $env:RUNNER_TEMP "Tylina-$Version-win-x64.exe"
  curl.exe -fLsS --retry 2 -o $file "https://github.com/tylina/tylina-issues/releases/download/v$Version/Tylina-$Version-win-x64.exe"
  if($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLower() -ne $Sha) { throw "Public installer digest mismatch: $Version" }
  $setup=Start-Process -FilePath $file -ArgumentList '/S',("/"+$Scope) -WindowStyle Hidden -PassThru
  try {
    if(-not $setup.WaitForExit(180000) -or $setup.ExitCode -ne 0) { throw "Installer failed: $Version" }
  } finally { $setup.Dispose() }
}
if(@(Get-Registration).Count -ne 0) { throw 'Unexpected preexisting installation' }
Install-Exact '0.15.5' 'ca6382d7b77652e4170e8b7279d00df1c10127777802cbfb8800917fd90ebb5d'
$old=Get-Install '0.15.5'
node scripts/verify-electron-locales.mjs $old.path
if($LASTEXITCODE -ne 0) { throw 'Old installed locale verification failed' }
node benchmarks/electron/windows-upgrade-profile-rehearsal.mjs old $old.target
if($LASTEXITCODE -ne 0) { throw 'Old synthetic profile rehearsal failed' }
# No prior uninstall or manual locale copying; install the exact public 0.15.6 over 0.15.5.
# Consume the exact successful release-run artifact before the public mirror is published.
$zip=Join-Path $env:RUNNER_TEMP 'tylina-0156-release-x64.zip'
$unpacked=Join-Path $env:RUNNER_TEMP 'tylina-0156-release-x64'
gh api 'repos/tylina/tylina/actions/artifacts/17674434155/zip' --method GET > $zip
if($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower() -ne '23f03db6aef8a50d9d25103fd985114585bf2682657a89adf774b8a403746591') { throw 'Exact release artifact ZIP mismatch' }
Expand-Archive -LiteralPath $zip -DestinationPath $unpacked
$file=(Get-Item -LiteralPath (Join-Path $unpacked 'Tylina-0.15.6-win-x64.exe')).FullName
$sha=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLower()
Write-Output "EXACT_RELEASE_INSTALLER_SHA256=$sha"
$setup=Start-Process -FilePath $file -ArgumentList '/S',("/"+$Scope) -WindowStyle Hidden -PassThru
try {
  if(-not $setup.WaitForExit(180000) -or $setup.ExitCode -ne 0) { throw 'New installer failed' }
} finally { $setup.Dispose() }
$new=Get-Install '0.15.6'
foreach($field in @('path','target','guid','shortcut')) {
  if($old[$field] -ne $new[$field]) { throw "In-place upgrade changed $field" }
}
node scripts/verify-electron-locales.mjs $new.path
if($LASTEXITCODE -ne 0) { throw 'Upgraded installed locale verification failed' }
node benchmarks/electron/windows-upgrade-profile-rehearsal.mjs new $new.target
if($LASTEXITCODE -ne 0) { throw 'Upgraded profile or actual app smoke failed' }
Write-Output "Verified exact public 0.15.5 to release-run 0.15.6 in-place upgrade ($Scope), unchanged install path and shortcut."
