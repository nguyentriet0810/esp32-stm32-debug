# SPDX-License-Identifier: GPL-3.0-or-later
<#
.SYNOPSIS
Run VS Code Extension Host tests in isolated workspace-local user data and extension folders.
.DESCRIPTION
Copies only the selected native debugger dependency tree into a backend-specific test cache.
ProbeHost enables live tests; FlashLaunch explicitly enables programming the supplied F103 test ELF.
.PARAMETER TrustedTestWorkspace
Run the official trusted-test baseline only for the fixed cache workspace. Review that folder first.
#>
param(
    [ValidateSet('cortex', 'st', 'both')][string]$Backend = 'both',
    [switch]$FlashLaunch,
    [switch]$Packaged,
    [switch]$RealProject,
    [string]$ProbeHost = '',
    [string]$ElfPath = '',
    [string]$GdbPath = '',
    [switch]$TrustedTestWorkspace,
    [string]$CodePath = (Join-Path $env:LOCALAPPDATA 'Programs\Microsoft VS Code\Code.exe')
)
$ErrorActionPreference = 'Stop'
$probeExtensionRoot = Split-Path -Parent $PSScriptRoot
$probeHostCache = Join-Path $probeExtensionRoot '.cache\vscode-test-0.9'
$probeHostExtensions = Join-Path $probeHostCache "extensions-$Backend"
$probeHostWorkspace = Join-Path $probeHostCache 'workspace'
$probeHostControlWorkspace = Join-Path $probeHostCache 'control-workspace'
$probeHostWorkspaceFile = Join-Path $probeHostCache 'native-test.code-workspace'
$probeHostUserData = Join-Path $probeHostCache "user data $Backend"
$probeHostReport = Join-Path $probeHostCache ('result-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '.json')
if ($RealProject) {
    $probeHostExtensions = Join-Path $probeHostCache "extensions-project-$Backend"
    $probeHostUserData = Join-Path $probeHostCache "project user data $Backend"
    $probeHostWorkspace = Join-Path $probeHostCache "STM32 CMake project $Backend"
    $probeHostWorkspaceFile = Join-Path $probeHostCache "cmake-project-$Backend.code-workspace"
    $probeProjectSource = Join-Path (Split-Path -Parent $probeExtensionRoot) '05_stm32\stm32f103_magic_cmake'
}
if ($ProbeHost -and -not $RealProject -and (-not $ElfPath -or -not (Test-Path -LiteralPath $ElfPath -PathType Leaf))) {
    throw 'Live testing requires -ElfPath pointing to the STM32 ELF already running on the target.'
}
New-Item -ItemType Directory -Force -Path $probeHostExtensions, $probeHostWorkspace, $probeHostControlWorkspace, $probeHostUserData > $null
if ($RealProject) {
    Get-ChildItem -LiteralPath $probeProjectSource -Force | Where-Object { $_.Name -notin @('build', '.vscode') } |
        ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $probeHostWorkspace -Recurse -Force }
    $probeWorkspaceDefinition = Get-Content -LiteralPath (Join-Path $probeProjectSource 'stm32f103-magic.code-workspace') -Raw | ConvertFrom-Json
    $probeWorkspaceDefinition.folders = @(@{ name = 'STM32F103C8'; path = $probeHostWorkspace })
    $probeWorkspaceDefinition | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath $probeHostWorkspaceFile -Encoding utf8
} else {
    @{ folders = @(@{ name = 'Target project'; path = $probeHostWorkspace }, @{ name = 'Unrelated project'; path = $probeHostControlWorkspace }) } |
        ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $probeHostWorkspaceFile -Encoding utf8
}
$probeInstalledRoot = Join-Path $env:USERPROFILE '.vscode\extensions'
$probeDependencyQueue = [System.Collections.Generic.Queue[string]]::new()
if ($Backend -in @('cortex', 'both')) { $probeDependencyQueue.Enqueue('marus25.cortex-debug') }
if ($Backend -in @('st', 'both')) { $probeDependencyQueue.Enqueue('stmicroelectronics.stm32cube-ide-debug-generic-gdbserver') }
if ($RealProject) {
    $probeDependencyQueue.Enqueue('ms-vscode.cmake-tools')
    if ($Backend -in @('st', 'both')) {
        $probeDependencyQueue.Enqueue('stmicroelectronics.stm32cube-ide-build-cmake')
        $probeDependencyQueue.Enqueue('eclipse-cdt.memory-inspector')
    }
}
$probeCopied = [System.Collections.Generic.HashSet[string]]::new()
while ($probeDependencyQueue.Count -gt 0) {
    $probeDependencyId = $probeDependencyQueue.Dequeue()
    if (-not $probeCopied.Add($probeDependencyId)) { continue }
    $probeDependencyFolder = Get-ChildItem -LiteralPath $probeInstalledRoot -Directory |
        Where-Object { $_.Name -like "$probeDependencyId-*" } | Sort-Object Name -Descending | Select-Object -First 1
    if (-not $probeDependencyFolder) { throw "Install $probeDependencyId before running the host test." }
    Copy-Item -LiteralPath $probeDependencyFolder.FullName -Destination $probeHostExtensions -Recurse -Force
    $probeDependencyManifest = Get-Content -Raw -LiteralPath (Join-Path $probeDependencyFolder.FullName 'package.json') | ConvertFrom-Json
    foreach ($probeDependency in $probeDependencyManifest.extensionDependencies) { $probeDependencyQueue.Enqueue($probeDependency) }
}
# Rebuild only the isolated extension inventory after adding a dependency. VS Code
# otherwise retains its previous extensions.json and misses freshly copied tools.
$probeExtensionInventory = Join-Path $probeHostExtensions 'extensions.json'
if (Test-Path -LiteralPath $probeExtensionInventory) { Remove-Item -LiteralPath $probeExtensionInventory -Force }
$probeObsoleteInventory = Join-Path $probeHostExtensions '.obsolete'
if (Test-Path -LiteralPath $probeObsoleteInventory) { Remove-Item -LiteralPath $probeObsoleteInventory -Force }
$env:MAGIC_PROBE_TEST_REPORT = $probeHostReport
$env:MAGIC_PROBE_TEST_HOST = $ProbeHost
$env:MAGIC_PROBE_TEST_ELF = $ElfPath
$env:MAGIC_PROBE_TEST_GDB = $GdbPath
$env:MAGIC_PROBE_TEST_BACKEND = $Backend
$env:MAGIC_PROBE_TEST_NODE = (Get-Command node -ErrorAction Stop).Source
$env:MAGIC_PROBE_TEST_FLASH = if ($FlashLaunch) { '1' } else { '0' }
$env:MAGIC_PROBE_TEST_PACKAGE_ROOT = if ($Packaged) { $probeHostExtensions } else { '' }
$env:CMSIS_PACK_ROOT = Join-Path $env:LOCALAPPDATA 'stm32cube\packs'
# The Code CLI uses this variable, but the Extension Host needs the Electron application.
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$probeDevelopmentPath = $probeExtensionRoot
if ($Packaged) {
    $probeVersion = (Get-Content -LiteralPath (Join-Path $probeExtensionRoot 'package.json') -Raw | ConvertFrom-Json).version
    $probeVsix = Join-Path $probeExtensionRoot "dist\magic-debugger-tool-$probeVersion.vsix"
    if (-not (Test-Path -LiteralPath $probeVsix -PathType Leaf)) { throw 'Run npm run package before -Packaged.' }
    $probeCli = Get-Command code.cmd -ErrorAction Stop
    & $probeCli.Source --user-data-dir $probeHostUserData --extensions-dir $probeHostExtensions --install-extension $probeVsix --force
    if ($LASTEXITCODE -ne 0) { throw 'Could not install the local VSIX in the test profile.' }
    $probeDevelopmentPath = Join-Path $probeHostCache 'test-driver'
    New-Item -ItemType Directory -Force -Path $probeDevelopmentPath > $null
    '{"name":"magic-probe-test-driver","publisher":"magic-probe","version":"0.0.0","engines":{"vscode":"^1.90.0"},"main":"extension.js"}' |
        Set-Content -LiteralPath (Join-Path $probeDevelopmentPath 'package.json') -Encoding utf8
    'exports.activate = () => {};' | Set-Content -LiteralPath (Join-Path $probeDevelopmentPath 'extension.js') -Encoding utf8
}
$probeHostSuite = if ($RealProject) { 'test\host-project.js' } else { 'test\host.js' }
$probeHostArguments = @('--new-window', '--skip-welcome', '--skip-release-notes',
    '--user-data-dir', $probeHostUserData, '--extensions-dir', $probeHostExtensions,
    "--extensionDevelopmentPath=$probeDevelopmentPath", "--extensionTestsPath=$(Join-Path $probeExtensionRoot $probeHostSuite)",
    $probeHostWorkspaceFile)
# Official trusted-test baseline. Applies only to this process and the fixed cache workspace;
# no user/profile trust setting is changed. Use only after reviewing that test workspace.
if ($TrustedTestWorkspace) { $probeHostArguments += '--disable-workspace-trust' }
$probeHostQuotedArguments = $probeHostArguments | ForEach-Object { '"' + $_ + '"' }
$probeHostProcess = Start-Process -FilePath $CodePath -ArgumentList $probeHostQuotedArguments -WindowStyle Hidden -PassThru `
    -RedirectStandardOutput "$probeHostReport.stdout.log" -RedirectStandardError "$probeHostReport.stderr.log"
$probeHostDeadline = (Get-Date).AddSeconds($(if ($RealProject) { 480 } elseif ($FlashLaunch) { 240 } else { 100 }))
while (-not (Test-Path -LiteralPath $probeHostReport) -and -not $probeHostProcess.HasExited -and (Get-Date) -lt $probeHostDeadline) {
    Start-Sleep -Milliseconds 250
}
if (-not (Test-Path -LiteralPath $probeHostReport)) {
    if (-not $probeHostProcess.HasExited) { Stop-Process -Id $probeHostProcess.Id }
    throw "Extension Host did not produce a report. Inspect $probeHostCache."
}
Start-Sleep -Milliseconds 200
$probeHostResult = Get-Content -Raw -LiteralPath $probeHostReport | ConvertFrom-Json
$probeHostResult | Select-Object trusted, passed, error, extensionPath, backends, projects, mockLan, folderScope, failedBuildCleanup, connection, disconnected | ConvertTo-Json -Depth 7
if (-not $probeHostProcess.HasExited -and -not $probeHostProcess.WaitForExit(10000)) { Stop-Process -Id $probeHostProcess.Id }
if (-not $probeHostResult.passed) { throw 'Extension Host test failed; see the JSON report.' }
Write-Output "PASS isolated Extension Host: $probeHostReport"
