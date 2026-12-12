<#
.SYNOPSIS
Build F1/F4 acceptance images with geometry read from the probe.
.DESCRIPTION
Only writes inside 01_source. Test data must be backed up and restored by the acceptance harness.
#>
# SPDX-License-Identifier: GPL-3.0-or-later
param(
    [Parameter(Mandatory = $true)][ValidateRange(16, 2048)][int]$FlashKiB,
    [Parameter(Mandatory = $true)][ValidateRange(4, 320)][int]$SramKiB,
    [Parameter(Mandatory = $true)][string]$OutputDirectory,
    [string]$FixtureMagic = '0xf4a0cafe',
    [ValidateSet('f1', 'f4')][string]$Family = 'f4'
)
$ErrorActionPreference = 'Stop'
$fixtureSourceRoot = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))
$fixtureOutput = [IO.Path]::GetFullPath($OutputDirectory)
if (-not $fixtureOutput.StartsWith($fixtureSourceRoot + [IO.Path]::DirectorySeparatorChar,
    [StringComparison]::OrdinalIgnoreCase)) { throw 'Fixture output must stay within 01_source' }
if ($FixtureMagic -notmatch '^0x[0-9a-fA-F]{8}$') { throw 'Fixture magic must be 32-bit hex' }
$fixtureInput = Join-Path $fixtureSourceRoot 'tests/fixtures/stm32f411'
$fixtureCompiler = (Get-Command arm-none-eabi-gcc.exe -ErrorAction Stop).Source
$fixtureStack = '0x{0:x8}' -f (0x20000000 + $SramKiB * 1024)
$fixtureCpu = if ($Family -eq 'f1') { 'cortex-m3' } else { 'cortex-m4' }
$fixtureF1 = if ($Family -eq 'f1') { '1' } else { '0' }
New-Item -ItemType Directory -Path $fixtureOutput -Force | Out-Null
foreach ($fixtureVariant in @(@('fixture', '0x08000000'), @('fixture-offset', '0x08004000'))) {
    $fixtureArguments = @("-mcpu=$fixtureCpu", "-DFIXTURE_F1=$fixtureF1", '-mthumb', '-mfloat-abi=soft', '-std=gnu17',
        '-Os', '-g3', '-Wall', '-Wextra', '-Werror', '-ffreestanding', '-fno-builtin',
        '-fdata-sections', '-ffunction-sections', '-nostdlib', "-DFIXTURE_BASE=$($fixtureVariant[1])",
        "-DFIXTURE_STACK_TOP=$fixtureStack", "-DFIXTURE_MAGIC=$FixtureMagic",
        "-Wl,--defsym=FIXTURE_FLASH_BASE=$($fixtureVariant[1])",
        "-Wl,--defsym=FIXTURE_FLASH_BYTES=$($FlashKiB * 1024)",
        "-Wl,--defsym=FIXTURE_SRAM_BYTES=$($SramKiB * 1024)", '-Wl,--gc-sections',
        '-T', (Join-Path $fixtureInput 'linker.ld'), (Join-Path $fixtureInput 'startup.S'),
        (Join-Path $fixtureInput 'main.c'), '-o', (Join-Path $fixtureOutput "$($fixtureVariant[0]).elf"))
    & $fixtureCompiler @fixtureArguments
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
Write-Output "Built $Family fixtures: flash=$FlashKiB KiB, SRAM=$SramKiB KiB, stack=$fixtureStack"
