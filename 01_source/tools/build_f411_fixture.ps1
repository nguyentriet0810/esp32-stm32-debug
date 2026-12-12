<#
.SYNOPSIS
Build the temporary F411 acceptance images inside folder 01.
.DESCRIPTION
The test harness verifies a full original backup before programming either image and restores
that backup in finally. These are test images, not the firmware running on the ESP32 probe.
#>
# SPDX-License-Identifier: GPL-3.0-or-later
$ErrorActionPreference = 'Stop'
$fixtureSourceRoot = Split-Path -Parent $PSScriptRoot
$fixtureInput = Join-Path $fixtureSourceRoot 'tests/fixtures/stm32f411'
$fixtureOutput = Join-Path $fixtureSourceRoot '.cache/system-regression/f411-acceptance'
$fixtureCompiler = (Get-Command arm-none-eabi-gcc.exe -ErrorAction Stop).Source
New-Item -ItemType Directory -Path $fixtureOutput -Force | Out-Null
foreach ($fixtureVariant in @(@('fixture', '0x08000000'), @('fixture-offset', '0x08004000'))) {
    $fixtureArguments = @('-mcpu=cortex-m4', '-mthumb', '-mfloat-abi=soft', '-std=gnu17',
        '-Os', '-g3', '-Wall', '-Wextra', '-Werror', '-ffreestanding', '-fno-builtin',
        '-fdata-sections', '-ffunction-sections', '-nostdlib',
        "-DFIXTURE_BASE=$($fixtureVariant[1])",
        "-Wl,--defsym=FIXTURE_FLASH_BASE=$($fixtureVariant[1])", '-Wl,--gc-sections',
        '-T', (Join-Path $fixtureInput 'linker.ld'), (Join-Path $fixtureInput 'startup.S'),
        (Join-Path $fixtureInput 'main.c'), '-o', (Join-Path $fixtureOutput "$($fixtureVariant[0]).elf"))
    & $fixtureCompiler @fixtureArguments
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
Write-Output "Built F411 acceptance ELF images in $fixtureOutput"
