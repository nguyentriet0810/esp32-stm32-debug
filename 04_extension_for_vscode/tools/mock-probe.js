/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file mock-probe.js @brief Standalone ESP32-S3 MAGIC probe simulator implementing Firmware 0.8.3 / ICD v1.4 (Discovery + RSP + Memory-Map + magic_info identity-v1 + Live Watch). */
// Chạy thử: npm run mock -- --chip f103c8-128map | --chip wb06 | --chip u031 | --chip h7rs | --chip mp15 | --chip c5a3 | --chip nrf52 | --chip readonly
const dgram = require('node:dgram');
const net = require('node:net');
const { packet } = require('../src/probe/rsp');

const CHIP_PRESETS = {
    f103: {
        driver: 'STM32F1 L/M density M3', family: 'STM32F1', cpuid: 0x411fc231, deviceId: 0x20036410,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1ffff7e0, flashMapKiB: 64, flashSigKiB: 64,
        uidBase: 0x1ffff7e8, uid: [0x11223344, 0x55667788, 0x99aabbcc], canFlash: true, mapValid: true,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x5000"/><memory type="flash" start="0x08000000" length="0x10000"><property name="blocksize">0x400</property></memory></memory-map>'
    },
    'f103c8-128map': {
        // Giả lập đúng ca thực tế BMD F103C8: driver map báo 128 KiB nhưng thanh ghi F_SIZE báo 64 KiB!
        driver: 'STM32F1 L/M density M3', family: 'STM32F1', cpuid: 0x411fc231, deviceId: 0x20036410,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1ffff7e0, flashMapKiB: 128, flashSigKiB: 64,
        uidBase: 0x1ffff7e8, uid: [0x11223344, 0x55667788, 0x99aabbcc], canFlash: true, mapValid: true,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x5000"/><memory type="flash" start="0x08000000" length="0x20000"><property name="blocksize">0x400</property></memory></memory-map>'
    },
    f401: {
        driver: 'STM32F401 M4', family: 'STM32F4', cpuid: 0x410fc241, deviceId: 0x10006423,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff7a22, flashMapKiB: 256, flashSigKiB: 256,
        uidBase: 0x1fff7a10, uid: [0x40100001, 0x40100002, 0x40100003], canFlash: true, mapValid: true,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x10000"/><memory type="flash" start="0x08000000" length="0x10000"><property name="blocksize">0x4000</property></memory><memory type="flash" start="0x08010000" length="0x10000"><property name="blocksize">0x10000</property></memory><memory type="flash" start="0x08020000" length="0x20000"><property name="blocksize">0x20000</property></memory></memory-map>'
    },
    f411: {
        driver: 'STM32F411 M4', family: 'STM32F4', cpuid: 0x410fc241, deviceId: 0x10006431,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff7a22, flashMapKiB: 512, flashSigKiB: 512,
        uidBase: 0x1fff7a10, uid: [0x41100001, 0x41100002, 0x41100003], canFlash: true, mapValid: true,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x20000"/><memory type="flash" start="0x08000000" length="0x10000"><property name="blocksize">0x4000</property></memory><memory type="flash" start="0x08010000" length="0x10000"><property name="blocksize">0x10000</property></memory><memory type="flash" start="0x08020000" length="0x60000"><property name="blocksize">0x20000</property></memory></memory-map>'
    },
    f407: {
        driver: 'STM32F40x M4', family: 'STM32F4', cpuid: 0x410fc241, deviceId: 0x10076413,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff7a22, flashMapKiB: 1024, flashSigKiB: 1024,
        uidBase: 0x1fff7a10, uid: [0x40700001, 0x40700002, 0x40700003], canFlash: true, mapValid: true,
        memoryMapXml: '<memory-map><memory type="ram" start="0x10000000" length="0x10000"/><memory type="ram" start="0x20000000" length="0x20000"/><memory type="flash" start="0x08000000" length="0x10000"><property name="blocksize">0x4000</property></memory><memory type="flash" start="0x08010000" length="0x10000"><property name="blocksize">0x10000</property></memory><memory type="flash" start="0x08020000" length="0xe0000"><property name="blocksize">0x20000</property></memory></memory-map>'
    },
    g071: {
        driver: 'STM32G07 M0+', family: 'STM32G0', cpuid: 0x410cc601, deviceId: 0x20006460,
        dbgmcuAddr: 0x40015800, flashSizeAddr: 0x1fff75e0, flashMapKiB: 128, flashSigKiB: 128,
        uidBase: 0x1fff7590, uid: [0x60710001, 0x60710002, 0x60710003], canFlash: true, mapValid: true,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x9000"/><memory type="flash" start="0x08000000" length="0x20000"><property name="blocksize">0x800</property></memory></memory-map>'
    },
    g431: {
        driver: 'STM32G43 M4', family: 'STM32G4', cpuid: 0x410fc241, deviceId: 0x20006468,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff75e0, flashMapKiB: 128, flashSigKiB: 128,
        uidBase: 0x1fff7590, uid: [0x64310001, 0x64310002, 0x64310003], canFlash: true, mapValid: true,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x8000"/><memory type="flash" start="0x08000000" length="0x20000"><property name="blocksize">0x800</property></memory></memory-map>'
    },
    c031: {
        driver: 'STM32C03 M0+', family: 'STM32C0', cpuid: 0x410cc601, deviceId: 0x10006453,
        dbgmcuAddr: 0x40015800, flashSizeAddr: 0x1fff75a0, flashMapKiB: 32, flashSigKiB: 32,
        uidBase: 0x1fff7550, uid: [0xc0310001, 0xc0310002, 0xc0310003], canFlash: true, mapValid: true,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x3000"/><memory type="flash" start="0x08000000" length="0x8000"><property name="blocksize">0x800</property></memory></memory-map>'
    },
    h563: {
        driver: 'STM32H56 M33', family: 'STM32H5', cpuid: 0x411fd210, deviceId: 0x10006484,
        dbgmcuAddr: 0x44024000, flashSizeAddr: 0x08fff80c, flashMapKiB: 2048, flashSigKiB: 2048,
        uidBase: 0x08fff800, uid: [0x56300001, 0x56300002, 0x56300003], canFlash: true, mapValid: true,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0xa0000"/><memory type="flash" start="0x08000000" length="0x100000"><property name="blocksize">0x2000</property></memory><memory type="flash" start="0x08100000" length="0x100000"><property name="blocksize">0x2000</property></memory></memory-map>'
    },
    c5a3: {
        driver: 'STM32C5A M33', family: 'STM32C5', cpuid: 0x411fd210, deviceId: 0x10006495,
        dbgmcuAddr: 0x44024000, flashSizeAddr: 0x08fff80c, flashMapKiB: 1024, flashSigKiB: 1024,
        uidBase: 0x08fff800, uid: [0xc5a30001, 0xc5a30002, 0xc5a30003], canFlash: true, mapValid: true,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x40000"/><memory type="flash" start="0x08000000" length="0x80000"><property name="blocksize">0x2000</property></memory><memory type="flash" start="0x08080000" length="0x80000"><property name="blocksize">0x2000</property></memory></memory-map>'
    },
    h743: {
        driver: 'STM32H7 M7', family: 'STM32H7', cpuid: 0x411fc271, deviceId: 0x20036450,
        dbgmcuAddr: 0x5c001000, flashSizeAddr: 0x1ff1e880, flashMapKiB: 2048, flashSigKiB: 2048,
        uidBase: 0x1ff1e800, uid: [0x74300001, 0x74300002, 0x74300003], canFlash: true, mapValid: true,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x20000"/><memory type="ram" start="0x24000000" length="0x80000"/><memory type="flash" start="0x08000000" length="0x100000"><property name="blocksize">0x20000</property></memory><memory type="flash" start="0x08100000" length="0x100000"><property name="blocksize">0x20000</property></memory></memory-map>'
    },
    // --- Firmware 0.8.3 identity-v1 presets (real ST CMSIS addresses from uid_sources.json) ---
    u031: {
        driver: 'STM32U031 M0+', family: 'STM32U0', cpuid: 0x410cc601, deviceId: 0x10006459,
        dbgmcuAddr: 0x40015800, flashSizeAddr: 0x1fff3ea0, flashMapKiB: 64, flashSigKiB: 64,
        uidBase: 0x1fff3e50, uid: [0x13121110, 0x17161514, 0x1b1a1918], canFlash: true, mapValid: true,
        requiresIdentityClient: true, flashSizeWidth: 2, flashSizeEncoding: 'kib', flashStart: 0x08000000,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x3000"/><memory type="flash" start="0x08000000" length="0x10000"><property name="blocksize">0x800</property></memory></memory-map>'
    },
    u073: {
        driver: 'STM32U073 M0+', family: 'STM32U0', cpuid: 0x410cc601, deviceId: 0x10006489,
        dbgmcuAddr: 0x40015800, flashSizeAddr: 0x1fff6ea0, flashMapKiB: 256, flashSigKiB: 256,
        uidBase: 0x1fff6e50, uid: [0x23222120, 0x27262524, 0x2b2a2928], canFlash: true, mapValid: true,
        requiresIdentityClient: true, flashSizeWidth: 2, flashSizeEncoding: 'kib', flashStart: 0x08000000,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0xa000"/><memory type="flash" start="0x08000000" length="0x40000"><property name="blocksize">0x800</property></memory></memory-map>'
    },
    u385: {
        driver: 'STM32U385 M33', family: 'STM32U3', cpuid: 0x411fd210, deviceId: 0x10006454,
        dbgmcuAddr: 0xe0044000, flashSizeAddr: 0x0bfa07a0, flashMapKiB: 1024, flashSigKiB: 1024,
        uidBase: 0x0bfa0700, uid: [0x33323130, 0x37363534, 0x3b3a3938], canFlash: true, mapValid: true,
        requiresIdentityClient: true, flashSizeWidth: 2, flashSizeEncoding: 'kib', flashStart: 0x08000000,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x40000"/><memory type="flash" start="0x08000000" length="0x100000"><property name="blocksize">0x1000</property></memory></memory-map>'
    },
    l552: {
        driver: 'STM32L552 M33', family: 'STM32L5', cpuid: 0x410fd210, deviceId: 0x10006472,
        dbgmcuAddr: 0xe0044000, flashSizeAddr: 0x0bfa05e0, flashMapKiB: 512, flashSigKiB: 512,
        uidBase: 0x0bfa0590, uid: [0x43424140, 0x47464544, 0x4b4a4948], canFlash: true, mapValid: true,
        requiresIdentityClient: true, flashSizeWidth: 2, flashSizeEncoding: 'kib', flashStart: 0x08000000,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x40000"/><memory type="flash" start="0x08000000" length="0x80000"><property name="blocksize">0x800</property></memory></memory-map>'
    },
    h7rs: {
        driver: 'STM32H7RS M7', family: 'STM32H7RS', cpuid: 0x411fc271, deviceId: 0x10006485,
        dbgmcuAddr: 0x5c001000, flashSizeAddr: null, flashMapKiB: 64, flashSigKiB: 64,
        uidBase: 0x08fff800, uid: [0x53525150, 0x57565554, 0x5b5a5958], canFlash: true, mapValid: true,
        requiresIdentityClient: true, flashSizeWidth: 0, flashSizeEncoding: 'fixed-64k', flashStart: 0x08000000,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x10000"/><memory type="ram" start="0x24000000" length="0x70000"/><memory type="flash" start="0x08000000" length="0x10000"><property name="blocksize">0x2000</property></memory></memory-map>'
    },
    wb06: {
        driver: 'STM32WB06 M0+', family: 'STM32WB0', cpuid: 0x410cc601, deviceId: 0x00000021,
        dbgmcuAddr: 0x40000000, flashSizeAddr: 0x40001014, flashMapKiB: 256, flashSigKiB: 256,
        uidBase: 0x10001ef0, uid: [0x13121110, 0x17161514], canFlash: true, mapValid: true,
        requiresIdentityClient: true, flashSizeWidth: 4, flashSizeEncoding: 'words-minus-one', flashStart: 0x10040000,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x10000"/><memory type="flash" start="0x10040000" length="0x40000"><property name="blocksize">0x800</property></memory></memory-map>'
    },
    wba5: {
        driver: 'STM32WBA55 M33', family: 'STM32WBA', cpuid: 0x411fd210, deviceId: 0x10006492,
        dbgmcuAddr: 0xe0044000, flashSizeAddr: 0x0bf907a0, flashMapKiB: 1024, flashSigKiB: 1024,
        uidBase: 0x0bf90700, uid: [0x63626160, 0x67666564, 0x6b6a6968], canFlash: false, mapValid: true,
        requiresIdentityClient: true, flashSizeWidth: 2, flashSizeEncoding: 'kib', flashStart: 0x08000000,
        error: 'native_flash_driver_missing',
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x20000"/><memory type="flash" start="0x08000000" length="0x100000"><property name="blocksize">0x2000</property></memory></memory-map>'
    },
    wl3: {
        driver: 'STM32WL33 M0+', family: 'STM32WL3', cpuid: 0x410cc601, deviceId: 0x00000031,
        dbgmcuAddr: 0x40000000, flashSizeAddr: 0x40001014, flashMapKiB: 256, flashSigKiB: 256,
        uidBase: 0x10001ef0, uid: [0x73727170, 0x77767574], canFlash: false, mapValid: true,
        requiresIdentityClient: true, flashSizeWidth: 4, flashSizeEncoding: 'words-minus-one', flashStart: 0x10040000,
        error: 'native_flash_driver_missing',
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x8000"/><memory type="flash" start="0x10040000" length="0x40000"><property name="blocksize">0x800</property></memory></memory-map>'
    },
    mp15: {
        driver: 'STM32MP15 CM4', family: 'STM32MP15', cpuid: 0x410fc241, deviceId: 0x20006500,
        dbgmcuAddr: 0x50081000, flashSizeAddr: null, flashMapKiB: 0, flashSigKiB: null,
        uidBase: 0x5c005234, uid: [0x83828180, 0x87868584, 0x8b8a8988], canFlash: false, mapValid: true,
        requiresIdentityClient: true, flashSizeWidth: 0, flashSizeEncoding: 'none', flashStart: 0x00000000,
        error: 'no_internal_flash',
        memoryMapXml: '<memory-map><memory type="ram" start="0x10000000" length="0x60000"/></memory-map>'
    },
    f722: {
        driver: 'STM32F72x M7', family: 'STM32F7', cpuid: 0x411fc271, deviceId: 0x10006452,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1ff07a22, flashMapKiB: 512, flashSigKiB: 512,
        uidBase: 0x1ff07a10, uid: [0x93929190, 0x97969594, 0x9b9a9998], canFlash: true, mapValid: true,
        requiresIdentityClient: true, flashSizeWidth: 2, flashSizeEncoding: 'kib', flashStart: 0x08000000,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x40000"/><memory type="flash" start="0x08000000" length="0x80000"><property name="blocksize">0x4000</property></memory></memory-map>'
    },
    h7a3: {
        driver: 'STM32H7A3 M7', family: 'STM32H7', cpuid: 0x411fc271, deviceId: 0x10006480,
        dbgmcuAddr: 0x5c001000, flashSizeAddr: 0x08fff80c, flashMapKiB: 2048, flashSigKiB: 2048,
        uidBase: 0x08fff800, uid: [0xa3a2a1a0, 0xa7a6a5a4, 0xabaaa9a8], canFlash: true, mapValid: true,
        requiresIdentityClient: true, flashSizeWidth: 2, flashSizeEncoding: 'kib', flashStart: 0x08000000,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x20000"/><memory type="ram" start="0x24000000" length="0x100000"/><memory type="flash" start="0x08000000" length="0x200000"><property name="blocksize">0x2000</property></memory></memory-map>'
    },
    l1cat4: {
        driver: 'STM32L1 Cat4 M3', family: 'STM32L1', cpuid: 0x411fc231, deviceId: 0x10006436,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1ff800cc, flashMapKiB: 384, flashSigKiB: 384,
        uidBase: 0x1ff800d0, uid: [0xb3b2b1b0, 0xb7b6b5b4, 0xbbbab9b8], canFlash: true, mapValid: true,
        requiresIdentityClient: true, flashSizeWidth: 2, flashSizeEncoding: 'l1-category4', flashStart: 0x08000000,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0xc000"/><memory type="flash" start="0x08000000" length="0x60000"><property name="blocksize">0x100</property></memory></memory-map>'
    },
    l1cat2: {
        driver: 'STM32L1 Cat2 M3', family: 'STM32L1', cpuid: 0x411fc231, deviceId: 0x10006429,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1ff8004c, flashMapKiB: 128, flashSigKiB: 128,
        uidBase: 0x1ff80050, uid: [0xc3c2c1c0, 0xc7c6c5c4, 0xcbcac9c8], canFlash: true, mapValid: true,
        requiresIdentityClient: true, flashSizeWidth: 2, flashSizeEncoding: 'low-byte-kib', flashStart: 0x08000000,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x4000"/><memory type="flash" start="0x08000000" length="0x20000"><property name="blocksize">0x100</property></memory></memory-map>'
    },
    nrf52: {
        driver: 'Nordic nRF52840 M4', family: null, cpuid: 0x410fc241,
        flashMapKiB: 1024, flashSigKiB: null, canFlash: true, mapValid: true,
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x40000"/><memory type="flash" start="0x00000000" length="0x100000"><property name="blocksize">0x1000</property></memory></memory-map>'
    },
    readonly: {
        driver: 'ARM Cortex-M3 Generic (no flash driver)', family: null, cpuid: 0x411fc231,
        flashMapKiB: 64, flashSigKiB: null, canFlash: false, mapValid: true,
        error: 'Target flash driver is not implemented in probe firmware',
        memoryMapXml: '<memory-map><memory type="ram" start="0x20000000" length="0x4000"/><memory type="flash" start="0x08000000" length="0x10000"><property name="blocksize">0x400</property></memory></memory-map>'
    }
};

function parseArgs(argv) {
    const opts = {
        chip: 'f103',
        id: 'magic-mock01',
        name: '',
        host: '0.0.0.0',
        port: 2022,
        discoveryPort: 2023,
        liveWatchPort: 2024,
        forceBusy: false,
        liveWatch: true,
        magicInfo: true
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === '--chip' && argv[i + 1]) { opts.chip = argv[++i].toLowerCase(); }
        else if (arg === '--id' && argv[i + 1]) { opts.id = argv[++i]; }
        else if (arg === '--name' && argv[i + 1]) { opts.name = argv[++i]; }
        else if (arg === '--host' && argv[i + 1]) { opts.host = argv[++i]; }
        else if (arg === '--port' && argv[i + 1]) { opts.port = Number(argv[++i]); }
        else if (arg === '--discovery-port' && argv[i + 1]) { opts.discoveryPort = Number(argv[++i]); }
        else if (arg === '--live-port' && argv[i + 1]) { opts.liveWatchPort = Number(argv[++i]); }
        else if (arg === '--busy') { opts.forceBusy = true; }
        else if (arg === '--no-live-watch') { opts.liveWatch = false; }
        else if (arg === '--no-magic-info') { opts.magicInfo = false; }
    }
    if (!CHIP_PRESETS[opts.chip]) {
        throw new Error(`Unknown --chip '${opts.chip}'. Supported: ${Object.keys(CHIP_PRESETS).join(', ')}`);
    }
    opts.name ||= `MAGIC Mock ${opts.chip.toUpperCase()}`;
    return opts;
}

function uint16HexLE(value) {
    const buf = Buffer.alloc(2);
    buf.writeUInt16LE(value & 0xffff, 0);
    return buf.toString('hex');
}

function uint32HexLE(value) {
    const buf = Buffer.alloc(4);
    buf.writeUInt32LE(value >>> 0, 0);
    return buf.toString('hex');
}

function formatPresetUid(uidWords) {
    return uidWords.map(w => (w >>> 0).toString(16).padStart(8, '0')).join('');
}

async function startMockProbe(rawOptions = {}) {
    const chip = (rawOptions.chip ?? 'f103').toLowerCase();
    const opts = {
        chip, id: 'magic-mock01', name: `MAGIC Mock ${chip.toUpperCase()}`,
        host: '127.0.0.1', port: 2022, discoveryPort: 2023, liveWatchPort: 2024,
        forceBusy: false, liveWatch: true, magicInfo: true, identityMetadata: true,
        oChunkBytes: 511, ...rawOptions
    };
    opts.chip = chip;
    const preset = CHIP_PRESETS[opts.chip];
    const startedAt = Date.now();

    const buildCaps = () => {
        const caps = ['swd', 'connect-rst', 'memory-map'];
        if (opts.magicInfo) { caps.push('magic-info'); }
        if (opts.magicInfo && opts.identityMetadata) { caps.push('identity-metadata'); }
        if (opts.liveWatch) { caps.push('live-watch'); }
        return caps;
    };

    const buildIdentityDescriptor = () => {
        if (!preset.uid || !preset.dbgmcuAddr) { return undefined; }
        const encoding = preset.flashSizeEncoding ?? 'kib';
        const width = preset.flashSizeWidth ?? (encoding === 'words-minus-one' ? 4 : (encoding === 'fixed-64k' || encoding === 'none') ? 0 : 2);
        const sizeAddr = (encoding === 'fixed-64k' || encoding === 'none') ? null : preset.flashSizeAddr;
        return {
            schema: 1,
            device_addr: `0x${preset.dbgmcuAddr.toString(16).padStart(8, '0')}`,
            flash_size_addr: sizeAddr === null ? null : `0x${sizeAddr.toString(16).padStart(8, '0')}`,
            flash_size_width: width,
            flash_size_encoding: encoding,
            uid_addr: `0x${preset.uidBase.toString(16).padStart(8, '0')}`,
            uid_words: preset.uid.length,
            flash_start: `0x${(preset.flashStart ?? 0x08000000).toString(16).padStart(8, '0')}`
        };
    };

    const writeConsoleOutput = (socket, text) => {
        const raw = Buffer.from(text, 'utf8');
        const step = Math.max(1, opts.oChunkBytes || 511);
        for (let off = 0; off < raw.length; off += step) {
            socket.write(packet('O' + raw.subarray(off, off + step).toString('hex')));
        }
    };

    // Vùng SRAM giả lập 1 KiB tại 0x20000000 với các biến thay đổi theo thời gian thực cho Live Watch.
    const SRAM_BASE = 0x20000000;
    const sram = Buffer.alloc(1024);
    let counter = 0;
    const updateSram = () => {
        const elapsed = (Date.now() - startedAt) >>> 0;
        counter = (counter + 1) >>> 0;
        const tempC = 25.0 + 3.5 * Math.sin(elapsed / 1500);
        const pwm = Math.round(500 + 500 * Math.sin(elapsed / 800));
        const rpm = Math.round(500 * Math.cos(elapsed / 1200));
        sram.writeUInt32LE(elapsed, 0x00);      // 0x20000000: uint32 tick_ms
        sram.writeUInt32LE(counter, 0x04);      // 0x20000004: uint32 loop_counter
        sram.writeFloatLE(tempC, 0x08);         // 0x20000008: float32 temperature_c
        sram.writeUInt16LE(pwm, 0x0c);          // 0x2000000c: uint16 pwm_duty (0..1000)
        sram.writeInt16LE(rpm, 0x10);           // 0x20000010: int16 motor_rpm (-500..500)
    };
    updateSram();
    const sramTimer = setInterval(updateSram, 50);
    sramTimer.unref?.();

    let activeGdbClient;
    const liveSockets = new Set();

    // 1. TCP GDB RSP server (port 2022)
    const rspServer = net.createServer(socket => {
        if (opts.forceBusy || activeGdbClient) {
            socket.destroy();
            return;
        }
        activeGdbClient = socket;
        let attached = false;
        socket.setNoDelay(true);
        socket.on('close', () => { if (activeGdbClient === socket) { activeGdbClient = undefined; } });
        let buffer = '';
        socket.on('data', chunk => {
            buffer += chunk.toString('ascii');
            while (buffer.length) {
                if (buffer[0] === '\x03') { buffer = buffer.slice(1); socket.write(packet('T02')); continue; }
                if (/^[+-]/.test(buffer)) { buffer = buffer.slice(1); continue; }
                const end = buffer.indexOf('#');
                if (end < 0 || buffer.length < end + 3) { return; }
                const cmd = buffer.slice(1, end);
                buffer = buffer.slice(end + 3);
                socket.write('+');
                if (cmd === '!') {
                    socket.write(packet('OK'));
                } else if (cmd.startsWith('qRcmd,')) {
                    const text = Buffer.from(cmd.slice(6), 'hex').toString('utf8').trim();
                    let reply = '';
                    if (text === 'version') {
                        reply = 'Black Magic Probe (ESP32-S3 Mock v0.8.3)\nHardware Version 1\n';
                    } else if (text === 'swd_scan') {
                        reply = `Target voltage: 3.3V\nAvailable Targets:\nNo. Att Driver\n 1      ${preset.driver}\n`;
                    } else if (text === 'magic_info' || text === 'magic_info identity-v1') {
                        if (!opts.magicInfo) {
                            socket.write(packet(''));
                            continue;
                        }
                        const isIdentityOptIn = text === 'magic_info identity-v1';
                        const usable = preset.flashSigKiB ? Math.min(preset.flashMapKiB, preset.flashSigKiB) : preset.flashMapKiB;
                        const hasUid = Boolean(preset.uid);
                        const uidFormat = hasUid
                            ? (preset.uid.length === 2 ? 'stm32-u32-words64-hex' : 'stm32-u32-words-hex')
                            : null;
                        const descriptor = opts.identityMetadata ? buildIdentityDescriptor() : undefined;
                        let canFlash = preset.canFlash;
                        let error = preset.error ?? null;
                        if (!isIdentityOptIn && preset.requiresIdentityClient && canFlash && !error) {
                            canFlash = false;
                            error = 'identity_metadata_client_required';
                        }
                        const info = {
                            proto: 1,
                            probe: { fw: '0.8.3-mock', caps: buildCaps() },
                            target: {
                                attached,
                                driver: preset.driver,
                                family: preset.family ?? null,
                                cpuid: `0x${preset.cpuid.toString(16).padStart(8, '0')}`,
                                device_id: preset.deviceId !== undefined ? `0x${preset.deviceId.toString(16).padStart(8, '0')}` : null,
                                flash_map_kib: preset.flashMapKiB,
                                flash_signature_kib: preset.flashSigKiB ?? null,
                                flash_usable_kib: usable,
                                map_valid: preset.mapValid,
                                can_flash: canFlash,
                                uid_status: hasUid ? 'ok' : 'unsupported',
                                uid_format: uidFormat,
                                uid: hasUid ? formatPresetUid(preset.uid) : null,
                                ...(descriptor ? { identity: descriptor } : {}),
                                error
                            }
                        };
                        reply = `MAGIC_INFO_V1 ${JSON.stringify(info)}\n`;
                    } else if (text === 'uid') {
                        reply = preset.uid ? `0x${formatPresetUid(preset.uid)}\n` : 'UID unsupported\n';
                    } else if (text.startsWith('frequency') || text.startsWith('connect_rst')) {
                        reply = `${text} OK\n`;
                    }
                    if (reply) { writeConsoleOutput(socket, reply); }
                    socket.write(packet('OK'));
                } else if (cmd.startsWith('qXfer:memory-map:read::')) {
                    const match = /^qXfer:memory-map:read::([0-9a-fA-F]+),([0-9a-fA-F]+)$/.exec(cmd);
                    if (!match) { socket.write(packet('E01')); continue; }
                    const off = Number.parseInt(match[1], 16);
                    const len = Math.min(200, Number.parseInt(match[2], 16));
                    const xml = preset.memoryMapXml;
                    const slice = xml.slice(off, off + len);
                    const prefix = off + slice.length < xml.length ? 'm' : 'l';
                    socket.write(packet(prefix + slice));
                } else if (cmd.startsWith('vAttach;')) {
                    attached = true;
                    socket.write(packet('T05'));
                } else if (cmd === 'vRun;' || cmd === '?') {
                    socket.write(packet('T05'));
                } else if (cmd === 'D') {
                    attached = false;
                    socket.write(packet('OK'));
                    socket.end();
                } else if (cmd.startsWith('m')) {
                    const match = /^m([0-9a-fA-F]+),([0-9a-fA-F]+)$/.exec(cmd);
                    if (!match) { socket.write(packet('E01')); continue; }
                    const addr = Number.parseInt(match[1], 16);
                    const len = Math.min(256, Number.parseInt(match[2], 16));
                    if (addr === 0xe000ed00 && len === 4) {
                        socket.write(packet(uint32HexLE(preset.cpuid)));
                    } else if (preset.dbgmcuAddr && addr === preset.dbgmcuAddr && len === 4) {
                        socket.write(packet(uint32HexLE(preset.deviceId)));
                    } else if (preset.flashSizeAddr && preset.flashSigKiB && addr === preset.flashSizeAddr && len === 4 && preset.flashSizeEncoding === 'words-minus-one') {
                        socket.write(packet(uint32HexLE((preset.flashSigKiB * 256 - 1) >>> 0)));
                    } else if (preset.flashSizeAddr && preset.flashSigKiB && addr === preset.flashSizeAddr && len === 2) {
                        const rawVal = preset.flashSizeEncoding === 'l1-category4'
                            ? (preset.flashSigKiB === 384 ? 0 : 1)
                            : preset.flashSigKiB;
                        socket.write(packet(uint16HexLE(rawVal)));
                    } else if (preset.uidBase && preset.uid && addr === preset.uidBase && len === preset.uid.length * 4) {
                        socket.write(packet(preset.uid.map(uint32HexLE).join('')));
                    } else if (addr >= SRAM_BASE && addr + len <= SRAM_BASE + sram.length) {
                        socket.write(packet(sram.subarray(addr - SRAM_BASE, addr - SRAM_BASE + len).toString('hex')));
                    } else {
                        socket.write(packet('00'.repeat(len)));
                    }
                } else {
                    socket.write(packet(''));
                }
            }
        });
    });

    await new Promise((resolve, reject) => {
        rspServer.once('error', reject);
        rspServer.listen(opts.port, opts.host, () => { rspServer.off('error', reject); resolve(); });
    });
    const actualRspPort = rspServer.address().port;

    // 2. TCP Live Watch MEM-AP server (port 2024, NDJSON)
    let liveServer;
    let actualLivePort;
    if (opts.liveWatch) {
        liveServer = net.createServer(socket => {
            liveSockets.add(socket);
            socket.setNoDelay(true);
            socket.on('close', () => liveSockets.delete(socket));
            let lineBuffer = '';
            socket.on('data', chunk => {
                lineBuffer += chunk.toString('utf8');
                if (lineBuffer.length > 8192) { socket.destroy(); return; }
                let nl;
                while ((nl = lineBuffer.indexOf('\n')) >= 0) {
                    const line = lineBuffer.slice(0, nl).trim();
                    lineBuffer = lineBuffer.slice(nl + 1);
                    if (!line) { continue; }
                    let req;
                    try { req = JSON.parse(line); }
                    catch {
                        socket.write(JSON.stringify({ ok: false, code: 'BAD_REQUEST', error: 'Invalid JSON' }) + '\n');
                        continue;
                    }
                    if (req.op === 'ping') {
                        socket.write(JSON.stringify({ ok: true, proto: 1, maxItems: 32, maxBytes: 1024 }) + '\n');
                    } else if (req.op === 'read' && Array.isArray(req.items) && req.items.length >= 1 && req.items.length <= 32) {
                        updateSram();
                        const data = req.items.map(item => {
                            const addr = item?.addr;
                            const len = item?.len;
                            if (!Number.isInteger(addr) || !Number.isInteger(len) || len < 1 || len > 256) { return null; }
                            if (addr < SRAM_BASE || addr + len > SRAM_BASE + sram.length) { return null; }
                            return sram.subarray(addr - SRAM_BASE, addr - SRAM_BASE + len).toString('hex');
                        });
                        socket.write(JSON.stringify({ ok: true, ts: Date.now() - startedAt, data }) + '\n');
                    } else {
                        socket.write(JSON.stringify({ ok: false, code: 'BAD_REQUEST', error: 'Unsupported op or items' }) + '\n');
                    }
                }
            });
        });
        await new Promise((resolve, reject) => {
            liveServer.once('error', reject);
            liveServer.listen(opts.liveWatchPort, opts.host, () => { liveServer.off('error', reject); resolve(); });
        });
        actualLivePort = liveServer.address().port;
    }

    // 3. UDP Discovery responder (port 2023)
    const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    udp.on('message', (message, rinfo) => {
        if (message.toString('utf8') !== 'MAGIC_DISCOVER_V1') { return; }
        const reply = {
            proto: 1,
            id: opts.id,
            name: opts.name,
            port: actualRspPort,
            fw: '0.8.0-mock',
            mode: 'sta',
            busy: Boolean(opts.forceBusy || activeGdbClient),
            rssi: -48,
            caps: buildCaps(),
            ...(opts.liveWatch ? { liveWatchPort: actualLivePort } : {})
        };
        udp.send(Buffer.from(JSON.stringify(reply), 'utf8'), rinfo.port, rinfo.address);
    });
    await new Promise((resolve, reject) => {
        udp.once('error', reject);
        udp.bind(opts.discoveryPort, opts.host, () => { udp.off('error', reject); resolve(); });
    });
    const actualDiscoveryPort = udp.address().port;

    return {
        rspPort: actualRspPort,
        discoveryPort: actualDiscoveryPort,
        liveWatchPort: actualLivePort,
        async close() {
            clearInterval(sramTimer);
            activeGdbClient?.destroy();
            for (const s of liveSockets) { s.destroy(); }
            liveSockets.clear();
            await new Promise(resolve => udp.close(resolve));
            await new Promise(resolve => rspServer.close(resolve));
            if (liveServer) { await new Promise(resolve => liveServer.close(resolve)); }
        }
    };
}

if (require.main === module) {
    const opts = parseArgs(process.argv.slice(2));
    startMockProbe(opts).then(mock => {
        console.log(`MAGIC ESP32-S3 Mock Probe running (${opts.name} [${opts.id}], chip=${opts.chip})`);
        console.log(`  UDP Discovery : ${opts.host}:${mock.discoveryPort}`);
        console.log(`  TCP GDB RSP   : ${opts.host}:${mock.rspPort} (qXfer:memory-map + ${opts.magicInfo ? 'monitor magic_info' : 'legacy'})`);
        if (mock.liveWatchPort) {
            console.log(`  TCP Live Watch: ${opts.host}:${mock.liveWatchPort}`);
            console.log('  Simulated Live SRAM variables: 0x20000000..0x20000010');
        }
        console.log('Press Ctrl+C to stop.');
        const stop = () => { void mock.close().then(() => process.exit(0)); };
        process.once('SIGINT', stop);
        process.once('SIGTERM', stop);
    }).catch(error => {
        console.error(`Mock probe failed: ${error.message}`);
        process.exitCode = 1;
    });
}

module.exports = { CHIP_PRESETS, startMockProbe };
