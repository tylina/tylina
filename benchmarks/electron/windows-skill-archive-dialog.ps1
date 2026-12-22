# Ordinary file-dialog acceptance on a disposable GitHub-hosted Windows VM.
param(
    [Parameter(Mandatory=$true)][int]$AppProcessId,
    [Parameter(Mandatory=$true)][ValidateSet('Cancel','Select')][string]$Mode,
    [Parameter(Mandatory=$true)][string]$ArchivePath
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Native test dialog requires a disposable hosted Windows runner.'
}
$process = Get-Process -Id $AppProcessId
if ($process.ProcessName -ne 'Tylina') { throw 'Expected the isolated Tylina package process.' }
$archive = Get-Item -LiteralPath $ArchivePath
$tempPrefix = [IO.Path]::GetFullPath((Join-Path ([IO.Path]::GetTempPath()) 'tylina-agent-settings-smoke-'))
if (-not $archive.FullName.StartsWith($tempPrefix, [StringComparison]::OrdinalIgnoreCase) -or
    $archive.Name -ne 'lab-policy.zip' -or $archive.Length -gt 1024) {
    throw 'Expected the isolated benign ZIP fixture.'
}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$root = [System.Windows.Automation.AutomationElement]::RootElement
$condition = [System.Windows.Automation.PropertyCondition]::new(
    [System.Windows.Automation.AutomationElement]::ProcessIdProperty, $AppProcessId)
$deadline = [DateTime]::UtcNow.AddSeconds(10)
$dialog = $null
do {
    $matches = @($root.FindAll([System.Windows.Automation.TreeScope]::Children, $condition) |
        Where-Object { $_.Current.ClassName -eq '#32770' -and -not $_.Current.IsOffscreen })
    if ($matches.Count -gt 1) { throw 'Multiple native dialogs for the isolated process.' }
    if ($matches.Count -eq 1) { $dialog = $matches[0]; break }
    Start-Sleep -Milliseconds 100
} while ([DateTime]::UtcNow -lt $deadline)
if ($null -eq $dialog) { throw 'No visible file dialog for the isolated Tylina process.' }
Write-Output "Observed isolated native dialog: $($dialog.Current.Name)"
function Find-Control([string]$AutomationId, $ControlType) {
    $idCondition = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::AutomationIdProperty, $AutomationId)
    $elements = @($dialog.FindAll([System.Windows.Automation.TreeScope]::Descendants, $idCondition) |
        Where-Object { $_.Current.ControlType -eq $ControlType -and $_.Current.IsEnabled -and -not $_.Current.IsOffscreen })
    if ($elements.Count -ne 1) { throw "Expected one visible enabled control with ID $AutomationId, found $($elements.Count)." }
    return $elements[0]
}
# Identify the expected file chooser controls even in the cancel path.
$fileName = Find-Control '1001' ([System.Windows.Automation.ControlType]::Edit)
$open = Find-Control '1' ([System.Windows.Automation.ControlType]::Button)
$cancel = Find-Control '2' ([System.Windows.Automation.ControlType]::Button)
if ($open.Current.Name -ne 'Open' -or $cancel.Current.Name -ne 'Cancel') {
    throw 'Expected the standard English Open and Cancel file dialog controls.'
}
$button = if ($Mode -eq 'Cancel') { $cancel } else { $open }
if ($Mode -eq 'Select') {
    $value = $fileName.GetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern)
    $value.SetValue($archive.FullName)
}
$invoke = $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
$invoke.Invoke()
Write-Output "Native dialog $Mode invoked."
