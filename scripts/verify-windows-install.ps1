# Deterministic unattended per-user control on a disposable GitHub-hosted VM.
# This does not exercise normal interactive setup or UAC on a standard account.
param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('win32-x64', 'win32-arm64')]
    [string] $Runtime
)

$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or
    $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or
    $env:RUNNER_OS -ne 'Windows') {
    throw 'Installer acceptance requires a disposable GitHub-hosted Windows runner.'
}
$arch = $Runtime.Split('-')[-1]
if ($env:RUNNER_ARCH -ne $arch.ToUpperInvariant()) {
    throw "Unexpected native runner architecture: $env:RUNNER_ARCH"
}
$nodeArch = & node -p 'process.arch'
if ($LASTEXITCODE -ne 0 -or $nodeArch -ne $arch) {
    throw 'Windows installer acceptance requires native Node.js.'
}
$version = (Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).version
$installer = Get-Item -LiteralPath (Join-Path 'release' "Tylina-$version-win-$arch.exe")
$digest = (Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash
Write-Output "Exact installer: $($installer.Name) SHA256=$digest"

$uninstall = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall'
function Get-TylinaRegistration {
    if (Test-Path -LiteralPath $uninstall) {
        Get-ChildItem -LiteralPath $uninstall | Get-ItemProperty |
            Where-Object { $_.DisplayName -match '^Tylina(?:$| )' }
    }
}
$programs = [Environment]::GetFolderPath('Programs')
function Get-TylinaStartShortcut {
    Get-ChildItem -LiteralPath $programs -Filter 'Tylina.lnk' -File -Recurse
}
if (@(Get-TylinaRegistration).Count -ne 0 -or @(Get-TylinaStartShortcut).Count -ne 0) {
    throw 'Expected a fresh runner without existing per-user Tylina registration or shortcut.'
}

# Explicit per-user scope: not the no-switch interactive setup flow.
$setup = Start-Process -FilePath $installer.FullName -ArgumentList '/S', '/currentuser' -WindowStyle Hidden -PassThru
try {
    if (-not $setup.WaitForExit(180000)) {
        $setup.Kill()
        throw 'Per-user installer did not finish within three minutes.'
    }
    if ($setup.ExitCode -ne 0) {
        throw "Per-user installer exited with $($setup.ExitCode)."
    }
} finally {
    $setup.Dispose()
}

$registrations = @(Get-TylinaRegistration)
if ($registrations.Count -ne 1) { throw 'Missing or ambiguous current-user uninstall registration.' }
# electron-builder 26.15.3 writes InstallLocation under Software\APP_GUID,
# not under the Windows uninstall entry. The default generated app GUID
# is also the uninstall key name (UUID.v5, no backslashes to normalize).
$guid = $registrations[0].PSChildName
if ($guid -notmatch '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$') {
    throw 'Unexpected Tylina uninstall key; cannot identify the corresponding installation record.'
}
$installKey = Join-Path 'HKCU:\Software' $guid
$location = (Get-ItemProperty -LiteralPath $installKey -Name InstallLocation).InstallLocation
if (-not $location) { throw 'No registered install location.' }
$installPath = (Resolve-Path -LiteralPath $location.Trim('"')).Path
$local = (Resolve-Path -LiteralPath $env:LOCALAPPDATA).Path.TrimEnd('\') + '\'
if (-not $installPath.StartsWith($local, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Expected a per-user install under LocalAppData.'
}
$exe = (Get-Item -LiteralPath (Join-Path $installPath 'Tylina.exe')).FullName
$shortcuts = @(Get-TylinaStartShortcut)
if ($shortcuts.Count -ne 1) { throw 'Missing or ambiguous current-user Start shortcut.' }
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcuts[0].FullName)
$target = (Get-Item -LiteralPath $shortcut.TargetPath).FullName
if ($target -ne $exe -or $shortcut.Arguments) {
    throw 'Start shortcut does not point directly to the installed Tylina executable.'
}
Write-Output "Current-user Start shortcut target verified: $target"
& node scripts/verify-windows-payload-arch.mjs $arch $installPath
if ($LASTEXITCODE -ne 0) { throw 'Installed Windows executable architecture verification failed.' }
& node scripts/verify-electron-locales.mjs $installPath
if ($LASTEXITCODE -ne 0) { throw 'Installed Electron locale verification failed.' }

# Exercise the actual executable resolved from the shortcut, not win-unpacked.
# The existing Settings smoke launches with a unique disposable user profile.
$env:TYLINA_PACKAGED_EXECUTABLE = $target
$env:TYLINA_PACKAGED_RESOURCES = Join-Path $installPath 'resources'
try {
    & node scripts/desktop-native-notices.mjs verify
    if ($LASTEXITCODE -ne 0) { throw 'Installed runtime notice verification failed.' }
    & node benchmarks/electron/packaged-terminal-smoke.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Installed terminal smoke failed.' }
    & node benchmarks/electron/agent-settings-smoke.mjs --packaged
    if ($LASTEXITCODE -ne 0) { throw 'Installed Settings/Agent smoke failed.' }
    & node benchmarks/electron/packaged-pi-smoke.mjs
    if ($LASTEXITCODE -ne 0) { throw 'Installed built-in Pi smoke failed.' }
    & node benchmarks/electron/packaged-pi-smoke.mjs --responses
    if ($LASTEXITCODE -ne 0) { throw 'Installed built-in Pi Responses smoke failed.' }
} finally {
    Remove-Item Env:TYLINA_PACKAGED_EXECUTABLE -ErrorAction SilentlyContinue
    Remove-Item Env:TYLINA_PACKAGED_RESOURCES -ErrorAction SilentlyContinue
}

if ((Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash -ne $digest) {
    throw 'Installer bytes changed after acceptance.'
}
Write-Output "Hosted per-user installer control passed: $($installer.Name) SHA256=$digest"
Write-Output 'Interactive setup with UAC enabled is a separate acceptance item.'
