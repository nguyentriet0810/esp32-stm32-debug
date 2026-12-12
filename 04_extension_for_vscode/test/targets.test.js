/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { STM32_TARGETS, resolveTargetProfile, isValidStackPointer } = require('../src/core/targets');
const { parseElf, validateStm32Image } = require('../src/core/elf');
const backup = require('../src/core/backup');
const workflows = require('../src/probe/workflows');
const { validateSettings } = require('../src/core/config');
const { elfFixture } = require('./helpers');

function makeElf(size, stack) {
    const buf = elfFixture(size);
    buf.writeUInt32LE(stack >>> 0, 256);
    return buf;
}

test('target registry recognizes F103, F401/F411/F407, G0, and G4 profiles and rejects mismatches', () => {
    assert.equal(STM32_TARGETS.length, 11);
    const f411 = { cpuid: 0x410fc241, deviceId: 0x10006431, flashKiB: 512, uid: 'aabbccdd1122334455667788' };
    const f407 = { cpuid: 0x410fc241, deviceId: 0x10076413, flashKiB: 1024, uid: 'aabbccdd1122334455667788' };
    const g071 = { cpuid: 0x410cc601, deviceId: 0x20006460, flashKiB: 128, uid: '112233445566778899aabbcc' };
    const g431 = { cpuid: 0x410fc241, deviceId: 0x20006468, flashKiB: 128, uid: '0102030405060708090a0b0c' };

    assert.equal(resolveTargetProfile(f411).name, 'STM32F411');
    assert.equal(resolveTargetProfile(f407).name, 'STM32F405/407');
    assert.equal(resolveTargetProfile(g071).dbgmcuAddr, 0x40015800);
    assert.equal(resolveTargetProfile(g431).flashSizeAddr, 0x1fff75e0);

    // Core mismatch (M3 CPUID with F407 DEV_ID) must fail closed.
    assert.throws(() => resolveTargetProfile({ ...f407, cpuid: 0x411fc231 }), /STM32F103/);
    // Unsupported flash size for G071 must fail closed.
    assert.throws(() => resolveTargetProfile({ ...g071, flashKiB: 512 }), /STM32F103/);

    // Validate SRAM bounds (including F407 CCM SRAM).
    assert.equal(isValidStackPointer(0x20020000, resolveTargetProfile(f411)), true);
    assert.equal(isValidStackPointer(0x20020004, resolveTargetProfile(f411)), false);
    assert.equal(isValidStackPointer(0x10010000, resolveTargetProfile(f407)), true);
    assert.equal(isValidStackPointer(0x10010000, resolveTargetProfile(f411)), false);

    validateStm32Image(parseElf(makeElf(256, 0x20020000)), f411);
    validateStm32Image(parseElf(makeElf(256, 0x10010000)), f407);
    validateStm32Image(parseElf(makeElf(256, 0x20009000)), g071);
    validateStm32Image(parseElf(makeElf(256, 0x20008000)), g431);
    assert.throws(() => validateStm32Image(parseElf(makeElf(256, 0x2000a000)), g071), /SRAM/);
});

test('workflows inspectCommands and targetGuards use family-safe register addresses', () => {
    const inspectScript = workflows.inspectCommands(validateSettings({}));
    assert(inspectScript.includes('0x40015800'), 'Cortex-M0+ G0 must read DBGMCU at 0x40015800');
    assert(inspectScript.includes('0xe0042000'), 'Cortex-M3/M4 must read DBGMCU at 0xe0042000');
    assert(inspectScript.includes('0x1fff7a22'), 'F4 flash size register must be present');
    assert(inspectScript.includes('0x1fff75e0'), 'G0/G4 flash size register must be present');

    const f411 = { cpuid: 0x410fc241, deviceId: 0x10006431, flashKiB: 512, uid: 'aabbccdd1122334455667788' };
    const f4Backup = workflows.backupCommands(validateSettings({}), f411, '/tmp/backup.bin');
    assert(f4Backup.includes('*(unsigned short *)0x1fff7a22 != 512'));
    assert(f4Backup.includes('*(unsigned int *)0x1fff7a10 != 0xaabbccdd'));
    assert(f4Backup.includes('0x08000000 0x8080000'));

    const g071 = { cpuid: 0x410cc601, deviceId: 0x20006460, flashKiB: 128, uid: '112233445566778899aabbcc' };
    const g0Backup = workflows.backupCommands(validateSettings({}), g071, '/tmp/backup.bin');
    assert(g0Backup.includes('*(unsigned int *)0x40015800 != 0x20006460'));
    assert(g0Backup.includes('*(unsigned short *)0x1fff75e0 != 128'));
    assert(g0Backup.includes('*(unsigned int *)0x1fff7590 != 0x11223344'));
});

test('backup manifest and restore ELF work for multi-STM32 banks and stay backward-compatible with legacy F103 manifests', () => {
    const f411 = { cpuid: 0x410fc241, deviceId: 0x10006431, flashKiB: 512, uid: 'aabbccdd1122334455667788' };
    const bank512 = Buffer.alloc(512 * 1024, 0xff);
    makeElf(64, 0x20020000).subarray(256).copy(bank512);
    const manifest = backup.createManifest(bank512, f411, 'manual');
    assert.equal(manifest.format, 'magic-stm32-flash-backup');
    assert.equal(manifest.targetName, 'STM32F411');
    assert.equal(backup.validateBackup(manifest, bank512), manifest);
    const image = backup.backupImage(bank512, f411);
    assert.equal(image.loadBytes, 512 * 1024);

    // Legacy v0.3.0 F103 manifest format must still validate cleanly.
    const f103 = { cpuid: 0x411fc231, deviceId: 0x00006410, flashKiB: 64, uid: '123456780123456789abcdef' };
    const bank64 = Buffer.alloc(64 * 1024, 0xff);
    makeElf(64, 0x20005000).subarray(256).copy(bank64);
    const legacy = { ...backup.createManifest(bank64, f103, 'before-flash'), format: 'magic-f103-flash-backup' };
    delete legacy.targetName;
    delete legacy.targetFamily;
    assert.equal(backup.validateBackup(legacy, bank64), legacy);
});
