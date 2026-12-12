/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file targets.js @brief Resolve live memory maps and legacy STM32 register layouts. */
const CPUID_ADDR = 0xe000ed00;
const CPUID_MASK = 0xff00fff0;
const CORE_M0P = 0x4100c600;
const CORE_M3 = 0x4100c230;
const CORE_M4 = 0x4100c240;
const MAX_BACKUP_BYTES = 2 * 1024 * 1024; // Cap the size of a single backup read.

// Legacy UID addresses apply only to known layouts. Prefer the live descriptor.
const STM32_FAMILY_UID = Object.freeze([
    { family: 'STM32C0', pattern: /^STM32C0/i, dbgmcuAddr: 0x40015800, flashSizeAddr: 0x1fff75a0, uidBase: 0x1fff7550 },
    { family: 'STM32C5', pattern: /^STM32C5/i, dbgmcuAddr: 0x44024000, flashSizeAddr: 0x08fff80c, uidBase: 0x08fff800 },
    { family: 'STM32F1', pattern: /^STM32F1/i, dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1ffff7e0, uidBase: 0x1ffff7e8 },
    { family: 'STM32F0', pattern: /^STM32F0/i, dbgmcuAddr: 0x40015800, flashSizeAddr: 0x1ffff7cc, uidBase: 0x1ffff7ac },
    { family: 'STM32F3', pattern: /^STM32F3/i, dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1ffff7cc, uidBase: 0x1ffff7ac },
    { family: 'STM32F2', pattern: /^STM32F2/i, dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff7a22, uidBase: 0x1fff7a10 },
    { family: 'STM32F4', pattern: /^STM32F4/i, dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff7a22, uidBase: 0x1fff7a10 },
    { family: 'STM32F7', pattern: /^STM32F7/i, dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1ff0f442, uidBase: 0x1ff0f420 },
    { family: 'STM32G0', pattern: /^STM32G0/i, dbgmcuAddr: 0x40015800, flashSizeAddr: 0x1fff75e0, uidBase: 0x1fff7590 },
    { family: 'STM32G4', pattern: /^STM32G4/i, dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff75e0, uidBase: 0x1fff7590 },
    { family: 'STM32H5', pattern: /^STM32H5/i, dbgmcuAddr: 0x44024000, flashSizeAddr: 0x08fff80c, uidBase: 0x08fff800 },
    { family: 'STM32H7', pattern: /^STM32H7/i, dbgmcuAddr: 0x5c001000, flashSizeAddr: 0x1ff1e880, uidBase: 0x1ff1e800 },
    { family: 'STM32L0', pattern: /^STM32L0/i, dbgmcuAddr: 0x40015800, flashSizeAddr: 0x1ff8007c, uidBase: 0x1ff80050 },
    { family: 'STM32L1', pattern: /^STM32L1/i, dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1ff8004c, uidBase: 0x1ff80050 },
    { family: 'STM32L4', pattern: /^STM32L4/i, dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff75e0, uidBase: 0x1fff7590 },
    { family: 'STM32U5', pattern: /^STM32U5/i, dbgmcuAddr: 0xe0044000, flashSizeAddr: 0x0bfa07a0, uidBase: 0x0bfa0700 },
    { family: 'STM32WB', pattern: /^STM32WB/i, dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff75e0, uidBase: 0x1fff7590 },
    { family: 'STM32WL', pattern: /^STM32WL/i, dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff75e0, uidBase: 0x1fff7590 }
]);

// Batch GDB needs static geometry when the probe cannot supply a memory map.
const STM32_TARGETS = Object.freeze([
    {
        id: 'stm32f103-md', family: 'STM32F1', name: 'STM32F103', core: 'Cortex-M3',
        cpuidExpected: CORE_M3, devId: 0x410,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1ffff7e0, uidBase: 0x1ffff7e8,
        flashKiB: [64, 128],
        sramRanges: [{ start: 0x20000000, end: 0x20005000 }]
    },
    {
        id: 'stm32f401-bc', family: 'STM32F4', name: 'STM32F401xB/C', core: 'Cortex-M4',
        cpuidExpected: CORE_M4, devId: 0x423,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff7a22, uidBase: 0x1fff7a10,
        flashKiB: [128, 256],
        sramRanges: [{ start: 0x20000000, end: 0x20010000 }]
    },
    {
        id: 'stm32f401-de', family: 'STM32F4', name: 'STM32F401xD/E', core: 'Cortex-M4',
        cpuidExpected: CORE_M4, devId: 0x433,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff7a22, uidBase: 0x1fff7a10,
        flashKiB: [384, 512],
        sramRanges: [{ start: 0x20000000, end: 0x20018000 }]
    },
    {
        id: 'stm32f411', family: 'STM32F4', name: 'STM32F411', core: 'Cortex-M4',
        cpuidExpected: CORE_M4, devId: 0x431,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff7a22, uidBase: 0x1fff7a10,
        flashKiB: [256, 512],
        sramRanges: [{ start: 0x20000000, end: 0x20020000 }]
    },
    {
        id: 'stm32f407', family: 'STM32F4', name: 'STM32F405/407', core: 'Cortex-M4',
        cpuidExpected: CORE_M4, devId: 0x413,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff7a22, uidBase: 0x1fff7a10,
        flashKiB: [512, 1024],
        sramRanges: [
            { start: 0x20000000, end: 0x20020000 },
            { start: 0x10000000, end: 0x10010000 } // CCM SRAM
        ]
    },
    {
        id: 'stm32g03x', family: 'STM32G0', name: 'STM32G03x/G04x', core: 'Cortex-M0+',
        cpuidExpected: CORE_M0P, devId: 0x466,
        dbgmcuAddr: 0x40015800, flashSizeAddr: 0x1fff75e0, uidBase: 0x1fff7590,
        flashKiB: [16, 32, 64],
        sramRanges: [{ start: 0x20000000, end: 0x20002000 }]
    },
    {
        id: 'stm32g07x', family: 'STM32G0', name: 'STM32G07x/G08x', core: 'Cortex-M0+',
        cpuidExpected: CORE_M0P, devId: 0x460,
        dbgmcuAddr: 0x40015800, flashSizeAddr: 0x1fff75e0, uidBase: 0x1fff7590,
        flashKiB: [64, 128],
        sramRanges: [{ start: 0x20000000, end: 0x20009000 }]
    },
    {
        id: 'stm32g0bx', family: 'STM32G0', name: 'STM32G0B1/G0C1', core: 'Cortex-M0+',
        cpuidExpected: CORE_M0P, devId: 0x467,
        dbgmcuAddr: 0x40015800, flashSizeAddr: 0x1fff75e0, uidBase: 0x1fff7590,
        flashKiB: [256, 512],
        sramRanges: [{ start: 0x20000000, end: 0x20024000 }]
    },
    {
        id: 'stm32g431', family: 'STM32G4', name: 'STM32G431/G441', core: 'Cortex-M4',
        cpuidExpected: CORE_M4, devId: 0x468,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff75e0, uidBase: 0x1fff7590,
        flashKiB: [32, 64, 128],
        sramRanges: [{ start: 0x20000000, end: 0x20008000 }]
    },
    {
        id: 'stm32g47x', family: 'STM32G4', name: 'STM32G47x/G48x', core: 'Cortex-M4',
        cpuidExpected: CORE_M4, devId: 0x469,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff75e0, uidBase: 0x1fff7590,
        flashKiB: [128, 256, 512],
        sramRanges: [{ start: 0x20000000, end: 0x20020000 }]
    },
    {
        id: 'stm32g491', family: 'STM32G4', name: 'STM32G491/G4A1', core: 'Cortex-M4',
        cpuidExpected: CORE_M4, devId: 0x479,
        dbgmcuAddr: 0xe0042000, flashSizeAddr: 0x1fff75e0, uidBase: 0x1fff7590,
        flashKiB: [256, 512],
        sramRanges: [{ start: 0x20000000, end: 0x2001c000 }]
    }
]);

function resolveStm32FamilyByDriver(driver) {
    if (typeof driver !== 'string' || !driver.trim()) { return undefined; }
    const text = driver.trim();
    return STM32_FAMILY_UID.find(entry => entry.pattern.test(text));
}

function hasMemoryMap(target) {
    if (!target || !Number.isSafeInteger(target.flashStart) || !Number.isSafeInteger(target.flashBytes) || target.flashBytes <= 0) {
        return false;
    }
    return (Array.isArray(target.flashRegions) && target.flashRegions.length > 0) || target.mode === 'memory-map';
}

// A live map lets new targets supply their own memory ranges.
function resolveTargetProfile(target) {
    if (!target || typeof target !== 'object') {
        throw new Error('Target identity is missing.');
    }
    const id = target.identity;
    if (hasMemoryMap(target) || id) {
        const familyMeta = id ? undefined : (resolveStm32FamilyByDriver(target.driver) ??
            (target.family ? STM32_FAMILY_UID.find(entry => entry.family === target.family) : undefined));
        const flashStart = target.flashStart ?? id?.flashStart ?? 0;
        const flashBytes = target.flashBytes ?? (Number.isSafeInteger(target.flashKiB) ? target.flashKiB * 1024 : 0);
        return {
            id: target.family ? target.family.toLowerCase() : 'generic-bmd',
            family: familyMeta?.family ?? target.family ?? 'Generic',
            name: target.driver || familyMeta?.family || 'ARM Cortex-M',
            dynamic: true,
            flashStart,
            flashBytes,
            flashKiB: target.flashKiB ?? Math.round(flashBytes / 1024),
            sramRanges: Array.isArray(target.ramRegions) ? target.ramRegions : [],
            dbgmcuAddr: id ? id.deviceAddr : (target.dbgmcuAddr ?? familyMeta?.dbgmcuAddr),
            flashSizeAddr: id ? id.flashSizeAddr : (target.flashSizeAddr ?? familyMeta?.flashSizeAddr),
            uidBase: id ? id.uidAddr : (target.uidBase ?? familyMeta?.uidBase),
            uidWords: id ? id.uidWords : (target.uidFormat === 'stm32-u32-words64-hex' ? 2 : 3),
            identity: id
        };
    }
    const devId = target.deviceId & 0xfff;
    const core = (target.cpuid & CPUID_MASK) >>> 0;
    const profile = STM32_TARGETS.find(entry => entry.devId === devId && entry.cpuidExpected === core);
    if (!profile || !profile.flashKiB.includes(target.flashKiB)) {
        throw new Error('Managed flash supports STM32F103, F401/F411/F407, G0 and G4 (or any chip with probe memory-map XML).');
    }
    return profile;
}

// The stack grows down, so its initial pointer may equal the exclusive end of RAM.
function isValidStackPointer(stack, profile) {
    if (!Number.isSafeInteger(stack) || stack % 8 !== 0) { return false; }
    if (!profile.sramRanges?.length) { return stack > 0; }
    return profile.sramRanges.some(range => stack > range.start && stack <= range.end);
}

module.exports = {
    CPUID_ADDR,
    CPUID_MASK,
    CORE_M0P,
    CORE_M3,
    CORE_M4,
    MAX_BACKUP_BYTES,
    STM32_FAMILY_UID,
    STM32_TARGETS,
    hasMemoryMap,
    resolveStm32FamilyByDriver,
    resolveTargetProfile,
    isValidStackPointer
};
