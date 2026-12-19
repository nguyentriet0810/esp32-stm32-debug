<h1 align="center">MAGIC</h1>

<p align="center">
  <strong>Wireless SWD debug probe for STM32, powered by ESP32-S3</strong><br>
  <strong>English</strong> · <a href="README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
  <a href="01_source/README.md"><img alt="Firmware 0.9.0" src="https://img.shields.io/badge/Firmware-0.9.0-087F73"></a>
  <a href="04_extension_for_vscode/README.md"><img alt="VS Code 0.9.0" src="https://img.shields.io/badge/VS_Code-0.9.0-1671B8"></a>
  <a href="04_extension_for_vscode/docs/FIRMWARE_ICD.md"><img alt="ICD v1.4" src="https://img.shields.io/badge/ICD-v1.4-555583"></a>
  <a href="LICENSE"><img alt="GPL-3.0-or-later" src="https://img.shields.io/badge/License-GPL--3.0--or--later-455566"></a>
</p>

Debug an STM32 over Wi-Fi from your existing Cortex-Debug or STM32CubeIDE project in VS Code. MAGIC runs on an ESP32-S3 next to the target. It connects to the STM32 over SWD, so only the probe needs to be wired to the board.

<p align="center">
  <a href="#quick-start">Quick start</a> · <a href="#tested-stm32-devices">Tested devices</a> · <a href="#build-from-source">Build from source</a> · <a href="#documentation">Documentation</a>
</p>

<p align="center">
  <a href="03_pcb/AI_PCB_OLED/README.md"><img src="03_pcb/AI_PCB_OLED/OLED-assembly.png" width="480" alt="KiCad render of the MAGIC REV 1.1 prototype with OLED, rotary encoder and SWD header"></a><br>
  <em>REV 1.1 OLED prototype · KiCad render · Physical fit and electrical testing pending</em>
</p>

## What you can do

- **Debug over LAN.** Discover a probe by ID and add a Wi-Fi configuration alongside your wired one. Use breakpoints, stepping, variables and the call stack in your debugger.
- **Watch a running target.** Sample RAM with Live Watch, plot values over time and export the buffered samples to CSV.
- **Program and recover.** Back up the application Flash, program an ARM ELF and verify the written sections by reading them back. Keep the backup image and its manifest together.
- **Configure the probe locally.** Use the SH1106 OLED and rotary encoder, set up Wi-Fi from a phone and access a FAT microSD card from the console.

## Quick start

Have a bare ESP32-S3 or need the VSIX? [Build the firmware and extension](#build-from-source) first. For a first session, use an STM32 with a known program and its matching ELF.

### 1. Wire the probe

Power the STM32 separately. Use a common ground and 3.3 V debug signals. The probe has no target voltage sensing or level shifting. See the [pinout](02_document/05_hardware_and_local_ui.md).

| Probe header | ESP32-S3 | STM32 |
|---|---|---|
| J4.1 | GND | GND |
| J4.2 | GPIO4 | SWDIO |
| J4.3 | GPIO5 | SWCLK |
| J4.5 | GPIO7 | nRST, required only for connect under reset |

### 2. Connect over Wi-Fi

Join the probe’s `MAGIC-PROBE` access point or put both devices on the same trusted LAN. To join a router, enable **STA setup** on the OLED, connect your phone to the probe and open `http://192.168.4.1`. Select **Scan Wi-Fi**, choose a 2.4 GHz network and press **Save and connect**. Use `status` in the serial monitor to see the assigned IP.

### 3. Attach from VS Code

1. Install the VSIX using **Extensions → Install from VSIX…**. Open a trusted STM32 workspace with a working Cortex-Debug or ST configuration. The ST path needs **STM32Cube Debug Generic GDB Server**.
2. Run **MAGIC Probe: Discover LAN Probes** from the Command Palette. Select the probe ID, then run **Check Connection**, **Scan SWD Targets** and **Inspect Target**.
3. Choose **Use MAGIC Wi-Fi Probe in Project** and select your wired configuration. MAGIC adds a second configuration with the suffix `(MAGIC Wi-Fi)`.
4. Select **Attach to Project without Flashing** to keep the program on the board. While paused, add a variable, select **Start Live Watch**, then resume execution.

> [!IMPORTANT]
> F5 with a Launch configuration can write Flash immediately. Before programming, confirm the target identity and keep both `backup.bin` and `backup.json`. Read the [Flash limits](#flash-limits) first.

## How it works

```mermaid
flowchart LR
    A["VS Code · ARM GDB"] -->|Local gateway| B["MAGIC extension"]
    B -->|Wi-Fi / LAN| C["ESP32-S3 probe"]
    C -->|SWD| D["STM32"]
```

| Service | Default port | Purpose |
|---|---|---|
| Discovery | UDP 2023 | Find the probe by ID after an IP change |
| GDB | TCP 2022 | Debug and program the target through Black Magic Debug |
| Live Watch | TCP 2024 | Read mapped RAM while the target runs |

A single task on the ESP32 owns SWD. Live Watch can share the probe with GDB, but a read may return `SWD_BUSY` during a debug operation. Discovery IDs help select a probe on a trusted LAN and provide no cryptographic authentication.

## Tested STM32 devices

**10 samples across 9 STM32 families.** Six families have been tested with firmware and VSIX 0.9.0 using ARM GDB and modules from the VSIX. F1, F4 and H5 still need a rerun on 0.9.0. Select a device to open its test report.

| Family | Tested device | Firmware | VSIX | Flash verified |
|---|---|---|---|---:|
| C5 | [NUCLEO-C562RE](01_source/docs/C5_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | 512 KiB |
| F1 | [F103](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4e7450fbbdd5bc1165ccae04ec993cb3fe/01_source/docs/F1_0_8_5_REGRESSION.md) | 0.8.5 | 0.8.3 | 64 KiB |
| F4 | [F401](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4e7450fbbdd5bc1165ccae04ec993cb3fe/01_source/docs/FIRMWARE_0_8_4_ACCEPTANCE.md) / [F411](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4e7450fbbdd5bc1165ccae04ec993cb3fe/01_source/docs/F4_0_8_5_REGRESSION.md) | 0.8.4 / 0.8.5 | 0.8.3 | 384 / 512 KiB |
| G0 | [G03/4 (0x466)](01_source/docs/G0_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | 32 KiB |
| G4 | [G47x](01_source/docs/G4_0_9_0_DEBUG.md) | 0.9.0 | 0.9.0 | 512 KiB |
| H5 | [NUCLEO-H503RB](https://github.com/nguyentriet0810/esp32-stm32-debug/blob/5ac13e4e7450fbbdd5bc1165ccae04ec993cb3fe/01_source/docs/H503_0_8_5_ACCEPTANCE.md) | 0.8.5 | 0.8.3 | 128 KiB |
| U5 | [U575/585](01_source/docs/U5_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | 2 MiB |
| WB | [WB35/55](01_source/docs/WB_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | 824 KiB (CPU1) |
| WBA | [WBA65](01_source/docs/WBA6_0_9_0_ACCEPTANCE.md) | 0.9.0 | 0.9.0 | 2 MiB |

The two F4 entries follow the same order across columns. G03/4, U575/585 and WB35/55 each refer to one sample identified at group level. The [driver catalog](01_source/docs/STM32_SUPPORT.md) covers 26 MCU groups and variants. Hardware results apply only to the samples above.

### Flash limits

> [!WARNING]
> **Do not use full-chip Erase on WB35/55 with VSIX 0.9.0.** It issues `monitor erase_mass`. The tested part had 200 KiB protected. Limit erases to the CPU1 application area reported by `flash_usable_kib` on your chip. [WB memory boundaries](01_source/docs/WB_0_9_0_ACCEPTANCE.md)

- **U575/585 and WBA65** — Set `magicProbe.operationTimeoutSeconds` to `600` for 2 MiB images. Programming and verification exceeded the default 120 seconds on the test LAN.
- **U575/585** — A write failed at 4 MHz. The full program, erase and restore cycle passed at 2 MHz.
- **IDE validation** — F5 still needs a hardware run with each adapter on 0.9.0. CPU2 on WB has not been tested.

<details>
<summary>Bench notes and SWD speeds for all ten samples</summary>

| Sample | Observed result |
|---|---|
| C562 | Passed 15/15 checks at 400 kHz and restored all 512 KiB. |
| F103 | Passed 17 checks at 400 kHz, including debug, Live Watch and restore. |
| F401 | Tested offset programming and restored the original blank image byte for byte. |
| F411 | Passed 17 checks at 400 kHz. One TCP 2024 timeout remains under investigation. |
| G03/4 | Programmed and read back 32 KiB at 100 kHz, then restored the original blank state. |
| G47x | Tested both banks at 1 MHz and restored 512 KiB from blank Flash. |
| H503 | Tested both banks, reads across SRAM boundaries and SWD reset without nRST. |
| U575/585 | Verified all 2,097,152 original bytes after restore at 2 MHz. |
| WB35/55 | Verified all 843,776 CPU1 application bytes at 2 MHz. |
| WBA65 | At 2 MHz, GDB reported 23 KB/s for programming and 26 KB/s for restore across two banks. |

After the `E01` fix, G47x and WB35/55 attached on the first attempt with blank application Flash at 100 kHz, 400 kHz, 1 MHz and 2 MHz.

</details>

## Build from source

The tested setup uses Windows x64, PowerShell, Git, Python 3.11 x64 and Node.js 22 or later. Git does not include the compiled firmware or VSIX.

### ESP32-S3 firmware

Clone with submodules to get ESP-IDF v6.1 and Black Magic Debug v2.1.0. Replace the Python path with your installation directory.

```powershell
git clone --recurse-submodules https://github.com/nguyentriet0810/esp32-stm32-debug.git
Set-Location esp32-stm32-debug
.\01_source\tools\setup.ps1 -PythonHome 'C:\Python311'
.\01_source\tools\dev.ps1 build
```

The Debug build goes to `01_source/build-vscode/`. Close the serial monitor and replace `COM9` with your probe’s USB Serial/JTAG port. The next commands flash the **ESP32-S3** and open its monitor.

```powershell
.\01_source\tools\dev.ps1 -p COM9 -b 460800 flash
.\01_source\tools\dev.ps1 -p COM9 monitor --no-reset
```

Try `help`, `status` and `diag`. Press `Ctrl+]` to exit. Run `.\open-vscode.ps1` to open the [probe workspace](esp32-probe.code-workspace). F5 there debugs the ESP32-S3. Open your application workspace to debug the STM32.

### VS Code extension

Run from the repository root. Save any validated VSIX before repackaging the same version. The [firmware regression suite](01_source/docs/REGRESSION.md) checks the SHA-256 of the original package.

```powershell
Set-Location 04_extension_for_vscode
npm.cmd ci --ignore-scripts
npm.cmd run verify
npm.cmd run package
```

Install `04_extension_for_vscode/dist/magic-debugger-tool-0.9.0.vsix` using **Extensions → Install from VSIX…**.

## Hardware

- [AI_PCB · REV 1.0](03_pcb/AI_PCB/AI_PCB.kicad_pro) — ESP32-S3 N16R8, revision C schematic, SWD header, rotary encoder and microSD.
- [AI_PCB_OLED · REV 1.1](03_pcb/AI_PCB_OLED/README.md) — Prototype with a 1.3-inch SH1106 OLED on four standoffs. Print the [fit template](03_pcb/AI_PCB_OLED/output/pdf/OLED-fit-1to1.pdf) at 100% and check the module before fabrication. Keep both KiCad directories together for shared footprints and models.

## Documentation

Most detailed guides and test reports are in Vietnamese.

| Directory | Guides |
|---|---|
| [01_source](01_source/README.md) | [Firmware walkthrough](01_source/docs/DOC_MA_FIRMWARE.md) · [Hands-on lessons](01_source/step_by_step/README.md) · [Live Watch](01_source/docs/LIVE_WATCH_MEMORY.md) |
| [02_document](02_document/01_project_overview.md) | [Build](02_document/02_build_and_tooling.md) · [Architecture](02_document/10_project_logic.md) · [microSD](02_document/11_sd_storage.md) · [VS Code](02_document/12_vscode_debug.md) |
| [03_pcb](03_pcb/) | [Schematic](03_pcb/AI_PCB/AI_PCB.kicad_sch) · [OLED assembly](03_pcb/AI_PCB_OLED/README.md) |
| [04_extension_for_vscode](04_extension_for_vscode/README.md) | [ICD v1.4](04_extension_for_vscode/docs/FIRMWARE_ICD.md) · [Discovery](04_extension_for_vscode/docs/DISCOVERY_PROTOCOL.md) · [Test results](04_extension_for_vscode/docs/VALIDATION_0_9_0.md) |

## Roadmap and contributing

See the [firmware roadmap](01_source/ROADMAP.md) and [extension roadmap](04_extension_for_vscode/docs/ROADMAP.md) for open work on Flash limits, reconnects and IDE testing.

To [report an issue](https://github.com/nguyentriet0810/esp32-stm32-debug/issues), include your board, firmware and VSIX versions, SWD speed, debugger and steps to reproduce. Remove credentials, device IDs and Flash dumps from public reports. For code changes, follow the [coding guide](02_document/06_coding_standard.md) and describe which tests ran on a PC or on hardware.

## License and credits

Original MAGIC code is licensed under [GPL-3.0-or-later](LICENSE). MAGIC builds on ESP-IDF and Black Magic Debug, with portions of the SWD and platform port adapted from MCUViewer-probe. See [third-party notices](02_document/08_third_party_notices.md).
