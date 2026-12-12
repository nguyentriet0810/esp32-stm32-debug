/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
    UID_FORMAT,
    formatUidWords,
    parseMagicInfo,
    reconcileFlashBounds,
    assertTargetFlashable
} = require('../src/probe/target-info');
const { probeInspectTarget } = require('../src/probe/rsp');
const { parseElf, validateTargetImage } = require('../src/core/elf');
const workflows = require('../src/probe/workflows');
const { validateSettings } = require('../src/core/config');
const { startMockProbe } = require('../tools/mock-probe');
const { elfFixture } = require('./helpers');

test('Point 1: F103C8 with 128 KiB driver map and 64 KiB hardware signature is strictly bounded to 64 KiB', async t => {
    for (const magicInfo of [true, false]) {
        const mock = await startMockProbe({
            chip: 'f103c8-128map', host: '127.0.0.1', port: 0, discoveryPort: 0, liveWatchPort: 0, magicInfo
        });
        t.after(() => mock.close());

        const logs = [];
        const config = validateSettings({ host: '127.0.0.1', port: mock.rspPort });
        const inspected = await probeInspectTarget(config, { onOutput: text => logs.push(text) });

        assert.equal(inspected.source, magicInfo ? 'magic_info' : 'rsp-memory-map');
        assert.equal(inspected.flashMapKiB, 128);
        assert.equal(inspected.flashSignatureKiB, 64);
        assert.equal(inspected.flashKiB, 64);
        assert.equal(inspected.flashBytes, 65536);
        assert(logs.join('').includes('bounded to verified flash signature 64 KiB'));

        // A 70 KiB ELF fits the 128 KiB driver map, but MUST be rejected against the verified 64 KiB signature.
        const oversized = parseElf(elfFixture(70 * 1024));
        assert.throws(() => validateTargetImage(oversized, inspected), /64 KiB/);
    }

    assert.throws(() => reconcileFlashBounds({ mapFlashBytes: 65536, signatureKiB: 0xffff }), /Invalid target flash size/);
    assert.throws(() => reconcileFlashBounds({ mapFlashBytes: 65536, signatureKiB: 128 }), /exceeds probe memory map/);
    assert.throws(() => reconcileFlashBounds({ mapFlashBytes: 131072, signatureKiB: 64, usableKiB: 128 }), /exceeds verified flash limit/);
});

test('Point 2: UID uses one canonical stm32-u32-words-hex format and rejects mismatched formats', () => {
    const raw = Buffer.alloc(12);
    raw.writeUInt32LE(0x11223344, 0);
    raw.writeUInt32LE(0x55667788, 4);
    raw.writeUInt32LE(0x99aabbcc, 8);
    assert.equal(formatUidWords(raw), '112233445566778899aabbcc');
    assert.equal(formatUidWords(Buffer.alloc(12, 0x00)), undefined);
    assert.equal(formatUidWords(Buffer.alloc(12, 0xff)), undefined);

    const badFormat = 'MAGIC_INFO_V1 ' + JSON.stringify({
        proto: 1,
        probe: { caps: ['swd'] },
        target: {
            attached: true, driver: 'STM32F1', cpuid: '0x411fc231',
            map_valid: true, can_flash: true,
            uid_status: 'ok', uid_format: 'byte-order-hex', uid: '4433221188776655ccbbaa99', error: null
        }
    });
    assert.throws(() => parseMagicInfo(badFormat), new RegExp(UID_FORMAT));
});

test('Point 3: explicit map_valid, can_flash, and uid_status flags block unsafe programming with clear errors', async t => {
    const mock = await startMockProbe({ chip: 'readonly', host: '127.0.0.1', port: 0, discoveryPort: 0, liveWatchPort: 0 });
    t.after(() => mock.close());

    const config = validateSettings({ host: '127.0.0.1', port: mock.rspPort });
    const inspected = await probeInspectTarget(config);
    assert.equal(inspected.canFlash, false);
    assert.equal(inspected.mapValid, true);
    assert.match(inspected.error, /flash driver is not implemented/i);
    assert.throws(() => assertTargetFlashable(inspected), /flash driver is not implemented/i);

    assert.throws(() => assertTargetFlashable({ mapValid: false, canFlash: true, uidStatus: 'ok' }), /invalid target memory map/i);
    assert.throws(() => assertTargetFlashable({ mapValid: true, canFlash: false, uidStatus: 'ok', driver: 'Custom' }), /attach-only/i);
    assert.throws(() => assertTargetFlashable({ mapValid: true, canFlash: true, uidStatus: 'read_error' }), /factory UID/i);
});

test('Point 4: flash and backup scripts re-verify hardware flash signature and 96-bit UID before erase/load in the same session', async t => {
    const mock = await startMockProbe({ chip: 'f103c8-128map', host: '127.0.0.1', port: 0, discoveryPort: 0, liveWatchPort: 0 });
    t.after(() => mock.close());

    const config = validateSettings({ host: '127.0.0.1', port: mock.rspPort });
    const inspected = await probeInspectTarget(config);
    const image = parseElf(elfFixture());

    const flashScript = workflows.flashCommands(config, image, inspected, { elf: '/tmp/a.elf', readback: '/tmp/r.bin' });
    const infoIndex = flashScript.indexOf('monitor magic_info');
    const sigIndex = flashScript.indexOf('*(unsigned short *)0x1ffff7e0 != 64');
    const uidIndex = flashScript.indexOf('*(unsigned int *)0x1ffff7e8 != 0x11223344');
    const loadIndex = flashScript.indexOf('\nload\n');

    assert(infoIndex >= 0, 'in-session monitor magic_info should be logged');
    assert(sigIndex > infoIndex, 'flash signature must be re-checked after monitor magic_info');
    assert(uidIndex > infoIndex, '96-bit UID must be re-checked after monitor magic_info');
    assert(loadIndex > sigIndex && loadIndex > uidIndex, 'all identity guards must execute strictly before load/erase');

    const backupScript = workflows.backupCommands(config, inspected, '/tmp/b.bin');
    assert(backupScript.includes('dump binary memory b.bin 0x08000000 0x8010000'), 'backup must dump verified 64 KiB, not 128 KiB');
});
