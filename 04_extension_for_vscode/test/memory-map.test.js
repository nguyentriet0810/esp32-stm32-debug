/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { unescapeRsp, parseMemoryMapXml } = require('../src/probe/memory-map');
const { probeInspectTarget } = require('../src/probe/rsp');
const { parseElf, validateTargetImage } = require('../src/core/elf');
const backup = require('../src/core/backup');
const workflows = require('../src/probe/workflows');
const { validateSettings } = require('../src/core/config');
const { startMockProbe } = require('../tools/mock-probe');
const { runCompliance } = require('../tools/compliance-check');
const { elfFixture } = require('./helpers');

function customBaseElf(flashBase, stack, size = 64) {
    const buf = elfFixture(size);
    buf.writeUInt32LE(flashBase + 0x20, 24);
    buf.writeUInt32LE(flashBase, 60);
    buf.writeUInt32LE(flashBase, 64);
    buf.writeUInt32LE(flashBase, 136);
    buf.writeUInt32LE(stack >>> 0, 256);
    buf.writeUInt32LE(flashBase + 0x21, 260);
    return buf;
}

test('parseMemoryMapXml coalesces multi-sector flash banks and handles RSP escaping', () => {
    assert.equal(unescapeRsp('a}\x04b}\x03c'), 'a$b#c');

    const xml = `<memory-map>
        <memory type="ram" start="0x20000000" length="0x20000"/>
        <memory type="flash" start="0x08000000" length="0x10000"><property name="blocksize">0x4000</property></memory>
        <memory type="flash" start="0x08010000" length="0x10000"><property name="blocksize">0x10000</property></memory>
        <memory type="flash" start="0x08020000" length="0x60000"><property name="blocksize">0x20000</property></memory>
    </memory-map>`;
    const parsed = parseMemoryMapXml(xml);
    assert.equal(parsed.flashStart, 0x08000000);
    assert.equal(parsed.flashBytes, 512 * 1024);
    assert.equal(parsed.flashKiB, 512);
    assert.equal(parsed.flashRegions.length, 1);
    assert.equal(parsed.ramRegions.length, 1);

    assert.throws(() => parseMemoryMapXml('<other/>'), /memory-map/);
    assert.throws(() => parseMemoryMapXml('<memory-map><memory type="ram" start="0x20000000" length="0x1000"/></memory-map>'), /no flash/);
});

test('Tier 2 auto-inspect works for STM32H743 (2 MiB + family UID) without hardcoded per-chip profile', async t => {
    const mock = await startMockProbe({ chip: 'h743', host: '127.0.0.1', port: 0, discoveryPort: 0, liveWatchPort: 0 });
    t.after(() => mock.close());

    const config = validateSettings({ host: '127.0.0.1', port: mock.rspPort });
    const inspected = await probeInspectTarget(config);
    assert.equal(inspected.tier, 'stm32-uid');
    assert.equal(inspected.family, 'STM32H7');
    assert.equal(inspected.flashStart, 0x08000000);
    assert.equal(inspected.flashKiB, 2048);
    assert.equal(inspected.uid, '743000017430000274300003');
    assert.equal(inspected.ramRegions.length, 2);

    // Stack in H7 AXI SRAM (0x24080000) validates automatically via probe memory-map.
    const elf = customBaseElf(0x08000000, 0x24080000);
    const image = parseElf(elf, { flashBase: inspected.flashStart, flashEnd: inspected.flashStart + inspected.flashBytes });
    validateTargetImage(image, inspected);

    // Backup script targets full 2 MiB bank and guards H7 DBGMCU + UID registers.
    const backupScript = workflows.backupCommands(config, inspected, '/tmp/h7-backup.bin');
    assert(backupScript.includes('0x08000000 0x8200000'));
    assert(backupScript.includes('*(unsigned int *)0x5c001000 != 0x20036450'));
    assert(backupScript.includes('*(unsigned int *)0x1ff1e800 != 0x74300001'));
});

test('Tier 1 generic Memory Map supports non-STM32 MCUs (nRF52840 @ 0x00000000) end-to-end', async t => {
    const mock = await startMockProbe({ chip: 'nrf52', host: '127.0.0.1', port: 0, discoveryPort: 0, liveWatchPort: 0 });
    t.after(() => mock.close());

    const report = await runCompliance({ host: '127.0.0.1', port: mock.rspPort, discoveryPort: mock.discoveryPort });
    assert.equal(report.passed, true);
    assert(report.results.some(r => r.name.includes('Memory Map XML') && r.status === 'PASS'));

    const config = validateSettings({ host: '127.0.0.1', port: mock.rspPort });
    const inspected = await probeInspectTarget(config);
    assert.equal(inspected.tier, 'generic-memory-map');
    assert.equal(inspected.driver, 'Nordic nRF52840 M4');
    assert.equal(inspected.flashStart, 0x00000000);
    assert.equal(inspected.flashKiB, 1024);
    assert.equal(inspected.uid, undefined);

    // ELF linked at 0x00000000 validates and wraps into a generic full-bank backup & restore image.
    const elf = customBaseElf(0x00000000, 0x20040000);
    const image = parseElf(elf, { flashBase: 0, flashEnd: inspected.flashBytes });
    validateTargetImage(image, inspected);

    const bank = Buffer.alloc(inspected.flashBytes, 0xff);
    elf.subarray(256).copy(bank);
    const manifest = backup.createManifest(bank, inspected, 'manual');
    assert.equal(manifest.format, 'magic-flash-backup');
    assert.equal(manifest.address, 0x00000000);
    assert.equal(backup.validateBackup(manifest, bank), manifest);
    backup.assertSameTarget(manifest.target, inspected);
    assert.throws(() => backup.assertSameTarget(manifest.target, { ...inspected, driver: 'RP2040' }), /different target MCU/);

    const restoreImage = backup.backupImage(bank, manifest.target);
    assert.equal(restoreImage.start, 0x00000000);
    assert.equal(restoreImage.loadBytes, 1024 * 1024);

    const backupScript = workflows.backupCommands(config, inspected, '/tmp/nrf-backup.bin');
    assert(backupScript.includes('dump binary memory nrf-backup.bin 0x00000000 0x100000'));
});

test('Tier 2 verified families cover STM32C0, STM32H5, and STM32C5 via both magic_info and RSP fallback', async t => {
    const cases = [
        {
            chip: 'c031', family: 'STM32C0', flashKiB: 32, stack: 0x20003000,
            dbgmcu: '0x40015800', flashSig: '0x1fff75a0', uidBase: '0x1fff7550', uid: 'c0310001c0310002c0310003'
        },
        {
            chip: 'h563', family: 'STM32H5', flashKiB: 2048, stack: 0x200a0000,
            dbgmcu: '0x44024000', flashSig: '0x8fff80c', uidBase: '0x8fff800', uid: '563000015630000256300003'
        },
        {
            chip: 'c5a3', family: 'STM32C5', flashKiB: 1024, stack: 0x20040000,
            dbgmcu: '0x44024000', flashSig: '0x8fff80c', uidBase: '0x8fff800', uid: 'c5a30001c5a30002c5a30003'
        }
    ];
    for (const item of cases) {
        for (const magicInfo of [true, false]) {
            const mock = await startMockProbe({
                chip: item.chip, host: '127.0.0.1', port: 0, discoveryPort: 0, liveWatchPort: 0, magicInfo
            });
            t.after(() => mock.close());

            const config = validateSettings({ host: '127.0.0.1', port: mock.rspPort });
            const inspected = await probeInspectTarget(config);
            assert.equal(inspected.tier, 'stm32-uid');
            assert.equal(inspected.family, item.family);
            assert.equal(inspected.flashKiB, item.flashKiB);
            assert.equal(inspected.flashSignatureKiB, item.flashKiB);
            assert.equal(inspected.uid, item.uid);

            const elf = customBaseElf(0x08000000, item.stack);
            const image = parseElf(elf, { flashBase: inspected.flashStart, flashEnd: inspected.flashStart + inspected.flashBytes });
            validateTargetImage(image, inspected);

            const backupScript = workflows.backupCommands(config, inspected, `/tmp/${item.chip}.bin`);
            assert(backupScript.includes(`*(unsigned int *)${item.dbgmcu} != `), `${item.family} DBGMCU guard missing`);
            assert(backupScript.includes(`*(unsigned short *)${item.flashSig} != ${item.flashKiB}`), `${item.family} FLASH_SIZE guard missing`);
            assert(backupScript.includes(`*(unsigned int *)${item.uidBase} != 0x${item.uid.slice(0, 8)}`), `${item.family} UID guard missing`);
        }
    }
});
