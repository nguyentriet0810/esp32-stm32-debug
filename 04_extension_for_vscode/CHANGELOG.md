# Changelog

All notable changes to **MAGIC Debugger Tool** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.9.0] - 2026-12-12

### Added
- Attach without flashing from a managed project profile, native restart and startup cancellation.
- Dashboard controls for debug, Live Watch and saved backups. Verify backups offline from the backup menu.
- Bounded Live Watch reconnect for ID-bound probes, visible sampling gaps and window-specific plot statistics.

### Fixed
- Recheck LAN probe ID before each TCP connection, follow DHCP changes and use the separate Live Watch port.
- Lock both probe ID and verified addresses. Retain the launch folder and Cortex toolchain settings throughout startup.
- Require sector-aligned offsets using live memory-map block sizes. Reject invalid legacy flash signatures and incomplete metadata.
- Surface failed auto-inspection in ICD checks. Compare live signature address and width during restore.
- Show the rollback backup even when programming fails. Firmware and the ICD v1.4 wire format remain unchanged.

## [0.8.3] - 2026-12-11

### Added
- **Firmware 0.8.3 Contract / ICD v1.4 — Descriptor-Driven Identity & UID64/UID96 (`src/probe/target-info.js`, `src/probe/rsp.js`, `src/probe/memory-map.js`, `src/probe/workflows.js`, `src/core/backup.js`)**:
  - **Dual Canonical UID Support**: Added full support for both `stm32-u32-words-hex` (UID96, 3 × 32-bit words, 24 lowercase hex) and `stm32-u32-words64-hex` (UID64, 2 × 32-bit words, 16 lowercase hex) with strict format/word-count/length consistency and all-zero/all-FF rejection (never padding UID64 or reading word 3).
  - **Identity Descriptor Schema 1 (`target.identity`)**: Validates and preserves `device_addr`, `flash_size_addr`, `flash_size_width`, `flash_size_encoding`, `uid_addr`, `uid_words`, and `flash_start` (supporting `0x10040000` for WB0/WL3, `0x00000000` for MP15/nRF52, and arbitrary `<memory-map>` flash bases).
  - **RSP Capability Negotiation & Multi-Packet `O` Assembly**: Detects `identity-metadata` capability in `probe.caps`, negotiates `monitor magic_info identity-v1` inside the same attached session, parses legacy `identity_metadata_client_required` replies cleanly, reassembles arbitrary multi-packet RSP `O` console streams byte-for-byte without inserted newlines, and fails closed on truncated/malformed metadata (never downgrading to generic).
  - **Descriptor-Driven Guards for All 6 Signature Encodings**: Generates pre-operation GDB guards (for `backup`, `erase`, `flash`, and `restore`) directly from `target.identity` across `kib`, `low-byte-kib`, `l1-category4`, `words-minus-one` (32-bit packed, raw `0xffff` = 256 KiB valid, protection mask `0x180000 == 0`), `fixed-64k` (H7R/S 64 KiB internal flash, live DEV_ID `0x485`, no fake signature register read), and `none` (MP15 UID-only, managed flash strictly blocked). Covers U0, U3, L5, H7R/S, WB0, WBA (2/5/6), WL3, MP15, and legacy variants F72x/H7A-B/L1.
  - **Strict Memory Map Validation (`src/probe/memory-map.js`)**: Rejects 32-bit wrapping regions, overlapping flash/RAM regions, flash/RAM cross-overlaps, and flash-start mismatches against `identity.flash_start`; allows RAM-only maps for UID-only targets like MP15.
  - **Backup Manifest v2 & v1 Migration (`src/core/backup.js`, `src/core/backup-store.js`)**: Persists `uidFormat`, `mode`, `driver`/`family`, `flashStart`/`flashBytes`, regions, and serialized `identity` descriptor so targets outside the static registry restore cleanly across VS Code restarts while maintaining full read/restore compatibility with legacy v1 UID96 backups and v0.8.2 blank `0xFF`/non-bootable restore. Live target metadata is always re-inspected on restore and never overwritten by manifest descriptors.
  - **Comprehensive Offline Test Suite & Mock Presets**: Added `test/identity-v1.test.js` and 0.8.3 mock presets (`u031`, `u073`, `u385`, `l552`, `h7rs`, `wb06`, `wba5`, `wl3`, `mp15`, `f722`, `h7a3`, `l1cat4`, `l1cat2`) in `tools/mock-probe.js`.

### Optimized
- **Zero-Jank UI, Transport Reuse & Non-`0x08000000` Standalone ELF Support**:
  - Auto-detected ELF load base (`detectElfFlashBase`) during standalone ELF selection so `0x10040000` (WB0/WL3) and `0x00000000` (nRF52) ELFs work before target inspection.
  - Added in-memory DHCP rediscovery endpoint caching in `LanTcpTransport` + guaranteed `TCP_NODELAY` on gateway/bridge sockets and `unref()` on RSP timers.
  - Deduplicated `LiveWatchClient.setStatus()` and VS Code `setContext` IPC calls, cached `resolveGdb()` health checks, throttled Live Watch TreeView redraws to ~10 Hz at 20 Hz streaming, gated hidden Webview IPC (`LivePlotterPanel`/`DashboardPanel`), and switched Plotter canvas/legend updates to `requestAnimationFrame` + in-place DOM updates.
  - Exposed rich target tooltips (Flash base, UID64/96, `magic_info` mode, errors) and `probeCaps` detection from `inspect()` even without UDP discovery.
  - Added per-workspace Live Watch persistence (`workspaceState`), automatic Live Watch pause/resume around Flash/Backup/Restore/F5 launch operations, and a fast direct-RSP **Reset MCU** (`magicProbe.resetTarget`) action on the Sidebar and Dashboard.

## [0.8.2] - 2026-12-11

### Fixed
- **Non-Bootable & Blank (`0xFF`) Backup Restoration (`src/core/backup.js`, `src/core/elf.js`, `src/probe/workflows.js`)**:
  - Allowed `backupImage()` and `prepareRestore()`/`restore()` to restore full-bank backups taken from erased/blank chips (all `0xFF`) or non-bootable flash images while strictly preserving chip UID, device identity, flash bank size, and SHA-256 verification.
  - Updated `flashCommands()` to skip post-flash `hbreak`/`run` when restoring non-bootable/blank images (avoiding lockup timeouts) while still enforcing in-session UID/signature guards, `compare-sections`, and byte-for-byte readback verification.
  - Kept normal `Flash ELF` (`parseElf` / `validateStm32Image`) strictly requiring a valid bootable Cortex-M vector table and SRAM stack pointer.

## [0.8.1] - 2026-12-10

### Added
- **STM32C0, STM32H5 & STM32C5 Family Support (18 Verified STM32 Families in Tier 2)**:
  - Added STMicroelectronics-verified register definitions (from official `cmsis_device_c0`, `cmsis_device_h5`, `stm32c5xx-dfp` headers & RM0490/RM0481/RM0522) to `STM32_FAMILY_UID` in `src/core/targets.js` and `docs/FIRMWARE_ICD.md`:
    - **STM32C0**: `DBGMCU=0x40015800`, `FLASHSIZE=0x1FFF75A0`, `UID_BASE=0x1FFF7550`
    - **STM32H5 & STM32C5**: `DBGMCU=0x44024000` (AHB3 CPU alias), `FLASHSIZE=0x08FFF80C`, `UID_BASE=0x08FFF800`
  - Added `c031`, `h563`, and `c5a3` chip simulation presets to `tools/mock-probe.js` and full RSP/magic_info/GDB-guard tests in `test/memory-map.test.js`.

## [0.8.0] - 2026-12-10

### Added
- **Firmware–Extension Contract ICD v1.3 (`docs/FIRMWARE_ICD.md`, `src/probe/target-info.js`)**:
  - **Post-attach Memory Map + Hardware Signature Reconciliation**: Always reads `<memory-map>` after `vAttach` and bounds usable flash to `min(flash_map_kib, flash_signature_kib)` (safely clamping e.g. STM32F103C8 128 KiB driver maps to the verified 64 KiB signature).
  - **Single Canonical UID Format (`stm32-u32-words-hex`)**: Standardized 24-hex lowercase `W0||W1||W2` word format across console, `monitor magic_info`, GDB guards, and backup manifests; used strictly for device identity (never for inferring chip/flash size).
  - **Structured In-Session Identity & Capability Command (`monitor magic_info`)**: Parses `MAGIC_INFO_V1` JSON inside the active GDB session with explicit `map_valid`, `can_flash`, `uid_status` (`ok`/`unsupported`/`read_error`), `flash_map_kib`/`flash_signature_kib`/`flash_usable_kib`, and `error` flags.
  - **Session-Scoped Guards & Cache Invalidation**: Re-verifies hardware flash signature and 96-bit UID immediately before erase/load in the same GDB session, and clears cached target state on probe switch, disconnect, or reconnect.
- Added `f103c8-128map` and `readonly` simulation presets to `tools/mock-probe.js`, `monitor magic_info` validation to `tools/compliance-check.js`, and `test/contract-v13.test.js`.

## [0.7.0] - 2026-12-10

### Added
- **2-Tier Smart Flash Management Architecture**:
  - **Tier 1 (Universal ARM Cortex-M via Probe Memory Map)**: Reads GDB `<memory-map>` XML directly over RSP (`qXfer:memory-map:read::`) via `src/probe/memory-map.js` and `probeInspectTarget` in `src/probe/rsp.js`, automatically discovering exact Flash start/size and RAM regions for **any MCU supported by Black Magic Debug** (all STM32 families up to 2 MiB, nRF52, RP2040, GD32...) with zero per-chip hardcoding.
  - **Tier 2 (Automatic STM32 Family 96-bit UID)**: Automatically detects 15 STM32 families (`F0/F1/F2/F3/F4/F7/G0/G4/H7/L0/L1/L4/U5/WB/WL`) from `swd_scan` driver names and reads `DBGMCU_IDCODE` + 96-bit factory UID over RSP to bind backups to the exact physical STM32 chip.
- **Firmware ICD v1.2 (`docs/FIRMWARE_ICD.md`)**: Documented the 2-tier architecture, `qXfer:memory-map:read::` XML contract, driver naming conventions, `"memory-map"` discovery capability, and the 15-family STM32 UID reference table for ESP32-S3 firmware implementation.
- Upgraded `tools/mock-probe.js` (added `qXfer:memory-map:read::`, `h743` 2 MiB STM32H7, and `nrf52` @ `0x00000000` presets) and `tools/compliance-check.js` (added automated Memory-Map XML & 2-tier auto-inspect verification).

## [0.6.0] - 2026-12-10

### Added
- **Bootloader Offset Support (`magicProbe.flashOffset`)**: Program and verify applications linked above `0x08000000` (any 1 KiB-aligned offset such as `0x4000` or `0x8000`) while archiving the full bank (bootloader + app) before writing and verifying only the application region.
- **Live Watch Real-Time Plotter Webview (`src/ui/live-plotter.js`, `src/core/plotter-data.js`)**: Zero-dependency Canvas 2D waveform chart synced with `LiveWatchClient`, featuring per-channel toggle, live min/avg/max statistics, selectable `10s/30s/60s` time window, and safe RFC-4180 **Export CSV**.
- **MAGIC Probe Dashboard & Getting Started Webview (`src/ui/dashboard-view.js`, `src/core/diagnostics.js`)**: Single-click overview of active probe/target, discovered LAN probes, automated **Environment Health Check** (Workspace Trust, native debuggers, ARM GDB, MAGIC profiles), inline SVG SWD wiring guide, and **Export Diagnostics Report** (Markdown/JSON).

## [0.5.0] - 2026-12-09

### Added
- **Firmware Interface Control Document (`docs/FIRMWARE_ICD.md`)**: Official 3-channel contract between the VS Code extension and ESP32-S3 firmware (TCP `:2022` GDB RSP, UDP `:2023` Discovery v1.1 with `caps`/`liveWatchPort`, TCP `:2024` NDJSON Live Watch MEM-AP).
- **Standalone ESP32-S3 Mock Probe (`tools/mock-probe.js`) & Compliance Checker (`tools/compliance-check.js`)**: Develop and test all extension workflows locally (`npm run mock -- --chip f411`) and validate real ESP32-S3 firmware (`npm run compliance -- <ip>`).
- **Multi-STM32 Target Registry (`src/core/targets.js`)**: Expanded managed inspect, backup, flash, and restore support from F103-only to 11 STM32 profiles across **STM32F103**, **STM32F401/F411/F405/F407**, **STM32G0**, and **STM32G4** (with family-safe GDB register branching and 100% backward compatibility for legacy `magic-f103-flash-backup` manifests).
- **Sidebar Backup Manager (`src/core/backup-store.js`)**: Browse saved backups directly in the `Backups` sidebar group with 1-click Restore, Reveal in OS, Delete, and `Clean Up Old Flash Backups` (`pruneBackups` keeping latest N per chip UID).
- **Non-Intrusive Live Watch Foundation (`src/probe/live-watch.js`, `src/ui/live-watch-view.js`)**: Dedicated `Live Watch` view in the Activity Bar with NDJSON batch polling (`1..20 Hz`), 8 embedded data formats (`uint8`/`int8`/`uint16`/`int16`/`uint32`/`int32`/`float32`/`hex`), automatic C expression address resolution when paused, and capability detection via discovery `caps`.

## [0.4.0] - 2026-12-08

### Added
- Zero-dependency UDP LAN auto-discovery (`src/probe/discovery.js`) implementing MAGIC LAN Discovery v1 (`MAGIC_DISCOVER_V1` on UDP `2023`), with per-interface IPv4 subnet broadcast and strict reply validation.
- Automatic DHCP IP recovery in `LanTcpTransport`: when a bound `magicProbe.probeId` becomes unreachable at its last IP, the extension automatically rediscovers its updated LAN address and persists the new endpoint (or reports immediately if the probe is busy with another client).
- **LAN Probes** section in the `Probe & Target` sidebar and `Discover LAN Probes` / `Select Discovered LAN Probe` commands (`magicProbe.probeId`, `magicProbe.discoveryPort`).
- Quick **SWD Clock** selector (`magicProbe.setSwdClock`) and **Connect Under Reset** toggle (`magicProbe.toggleConnectUnderReset`) directly in the `Probe` sidebar section (applied on every probe connection).
- Probe transport abstraction (`src/probe/transport.js`) with `LanTcpTransport`, actionable LAN network diagnostics, and `createLocalBridge` so both interactive F5 sessions and batch ARM GDB jobs share one transport layer (ready for future Remote Relay/TLS).
- Fast RSP-native `checkConnection` and `scanTarget` in `src/probe/rsp.js` (no ARM GDB process required, measures LAN latency and displays probe firmware/latency in the sidebar).
- Canonical `probeId`-based cross-window locking in `src/probe/probe-lock.js`.
- MAGIC LAN Discovery v1 protocol specification (`docs/DISCOVERY_PROTOCOL.md`).

### Changed
- Standardized repository layout inside `04_extension_for_vscode` into layered source folders (`src/core/`, `src/debug/`, `src/probe/`, `src/ui/`), dedicated `src/controller.js`, and a minimal `src/extension.js` entry point.
- Added project engineering standards: `.editorconfig`, `jsconfig.json`, `CHANGELOG.md`, `docs/ARCHITECTURE.md`, and standalone `.vscode/` dev configurations.
- Enhanced `tools/check.js` with recursive syntax checks, asset verification, and `.vscodeignore` hygiene validation.

## [0.3.0] - 2026-11-27

### Added
- Managed F103 full-bank backup and restore with `backup.json` manifests bound to the STM32 96-bit factory UID, CPUID/device ID, flash size, and SHA-256 checksum.
- Atomic manifest persistence (`fsync` + rename) before the first flash write and rollback backup creation before restore.
- Support for real CMake Tools / STM32CubeIDE for VS Code project builds (`Debug` and `Release` presets) across Cortex-Debug and ST Generic GDB Server backends.
- Recovery smoke test runner (`tools/recovery-smoke.js`) and expanded unit/Extension Host test suites (30 unit tests).

## [0.2.0] - 2026-11-26

### Added
- Native debugger integration (`cortex-debug` external server and `stgdbtarget` ST Generic GDB Server) via a local loopback RSP bootstrap gateway (`127.0.0.1`).
- Surgical JSONC `launch.json` profile generation preserving existing wired configurations, comments, and compounds.
- Per-folder configuration scoping (`magicProbe.configurations`) and OS-owned cross-window endpoint locking.
- Managed F5 launch programming for STM32F103 medium-density (64/128 KiB) with immutable ELF snapshots, `compare-sections`, and byte-for-byte readback verification.

## [0.1.0] - 2026-11-20

### Added
- Initial MAGIC Wi-Fi/SWD probe sidebar controls, connection check, SWD scan, STM32F103 inspection, and standalone ELF flash workflow.
