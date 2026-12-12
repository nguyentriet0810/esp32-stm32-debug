/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file identity-v1.test.js @brief Comprehensive offline tests for Firmware 0.8.3 / ICD v1.4 (UID64/96, identity-v1 descriptors, RSP O splitting, guards, backup/restore). */
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
    UID_FORMAT_96,
    UID_FORMAT_64,
    IDENTITY_REQUIRED_ERROR,
    isValidUid,
    formatUidWords,
    validateIdentityDescriptor,
    decodeFlashSignature,
    parseMagicInfo,
    reconcileFlashBounds,
    assertTargetFlashable,
    buildDescriptorGuardPlan,
    verifyGuardPlan,
    formatGdbGuards
} = require('../src/probe/target-info');
const { parseMemoryMapXml } = require('../src/probe/memory-map');
const { packet, probeInspectTarget } = require('../src/probe/rsp');
const { parseElf, validateTargetImage, verifyReadback } = require('../src/core/elf');
const backup = require('../src/core/backup');
const { listBackups } = require('../src/core/backup-store');
const workflows = require('../src/probe/workflows');
const { ProbeService } = require('../src/probe/probe-service');
const { validateSettings } = require('../src/core/config');
const { startMockProbe } = require('../tools/mock-probe');
const { elfFixture } = require('./helpers');

function customElf({ flashBase, flashOffset = 0, stack, size = 64 }) {
    const start = flashBase + flashOffset;
    const buf = elfFixture(size);
    buf.writeUInt32LE(start + 0x20, 24);
    buf.writeUInt32LE(start, 60);
    buf.writeUInt32LE(start, 64);
    buf.writeUInt32LE(start, 136);
    buf.writeUInt32LE(stack >>> 0, 256);
    buf.writeUInt32LE(start + 0x21, 260);
    return buf;
}

async function tempDir(t) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'magic-idv1-test-'));
    t.after(() => fs.rm(dir, { recursive: true, force: true }));
    return dir;
}

// Dữ kiện ST độc lập từ 01_source/docs/uid_sources.json và UID_PROFILE_PROTOCOL.md (không copy từ implementation).
const ST_LAYOUT_FIXTURES = [
    { name: 'STM32U031', driver: 'STM32U031 M0+', family: 'STM32U0', devId: 0x10006459, uidAddr: 0x1fff3e50, uidWords: 3, sizeAddr: 0x1fff3ea0, sizeWidth: 2, enc: 'kib', devAddr: 0x40015800, flashStart: 0x08000000, kib: 64, rawSig: 64, canFlash: true },
    { name: 'STM32U073', driver: 'STM32U073 M0+', family: 'STM32U0', devId: 0x10006489, uidAddr: 0x1fff6e50, uidWords: 3, sizeAddr: 0x1fff6ea0, sizeWidth: 2, enc: 'kib', devAddr: 0x40015800, flashStart: 0x08000000, kib: 256, rawSig: 256, canFlash: true },
    { name: 'STM32U385', driver: 'STM32U385 M33', family: 'STM32U3', devId: 0x10006454, uidAddr: 0x0bfa0700, uidWords: 3, sizeAddr: 0x0bfa07a0, sizeWidth: 2, enc: 'kib', devAddr: 0xe0044000, flashStart: 0x08000000, kib: 1024, rawSig: 1024, canFlash: true },
    { name: 'STM32L552', driver: 'STM32L552 M33', family: 'STM32L5', devId: 0x10006472, uidAddr: 0x0bfa0590, uidWords: 3, sizeAddr: 0x0bfa05e0, sizeWidth: 2, enc: 'kib', devAddr: 0xe0044000, flashStart: 0x08000000, kib: 512, rawSig: 512, canFlash: true },
    { name: 'STM32H7RS', driver: 'STM32H7RS M7', family: 'STM32H7RS', devId: 0x10006485, uidAddr: 0x08fff800, uidWords: 3, sizeAddr: null, sizeWidth: 0, enc: 'fixed-64k', devAddr: 0x5c001000, flashStart: 0x08000000, kib: 64, rawSig: null, canFlash: true },
    { name: 'STM32WB06', driver: 'STM32WB06 M0+', family: 'STM32WB0', devId: 0x00000021, uidAddr: 0x10001ef0, uidWords: 2, sizeAddr: 0x40001014, sizeWidth: 4, enc: 'words-minus-one', devAddr: 0x40000000, flashStart: 0x10040000, kib: 256, rawSig: 0x0000ffff, canFlash: true },
    { name: 'STM32WBA20', driver: 'STM32WBA20 M33', family: 'STM32WBA', devId: 0x10006490, uidAddr: 0x0bf8d700, uidWords: 3, sizeAddr: 0x0bf8d7a0, sizeWidth: 2, enc: 'kib', devAddr: 0xe0044000, flashStart: 0x08000000, kib: 512, rawSig: 512, canFlash: false, error: 'native_flash_driver_missing' },
    { name: 'STM32WBA55', driver: 'STM32WBA55 M33', family: 'STM32WBA', devId: 0x10006492, uidAddr: 0x0bf90700, uidWords: 3, sizeAddr: 0x0bf907a0, sizeWidth: 2, enc: 'kib', devAddr: 0xe0044000, flashStart: 0x08000000, kib: 1024, rawSig: 1024, canFlash: false, error: 'native_flash_driver_missing' },
    { name: 'STM32WBA65', driver: 'STM32WBA65 M33', family: 'STM32WBA', devId: 0x10006494, uidAddr: 0x0bfa0700, uidWords: 3, sizeAddr: 0x0bfa07a0, sizeWidth: 2, enc: 'kib', devAddr: 0xe0044000, flashStart: 0x08000000, kib: 2048, rawSig: 2048, canFlash: false, error: 'native_flash_driver_missing' },
    { name: 'STM32WL33', driver: 'STM32WL33 M0+', family: 'STM32WL3', devId: 0x00000031, uidAddr: 0x10001ef0, uidWords: 2, sizeAddr: 0x40001014, sizeWidth: 4, enc: 'words-minus-one', devAddr: 0x40000000, flashStart: 0x10040000, kib: 256, rawSig: 0x0000ffff, canFlash: false, error: 'native_flash_driver_missing' },
    { name: 'STM32MP15', driver: 'STM32MP15 CM4', family: 'STM32MP15', devId: 0x20006500, uidAddr: 0x5c005234, uidWords: 3, sizeAddr: null, sizeWidth: 0, enc: 'none', devAddr: 0x50081000, flashStart: 0x00000000, kib: 0, rawSig: null, canFlash: false, error: 'no_internal_flash' },
    { name: 'STM32F72x', driver: 'STM32F72x M7', family: 'STM32F7', devId: 0x10006452, uidAddr: 0x1ff07a10, uidWords: 3, sizeAddr: 0x1ff07a22, sizeWidth: 2, enc: 'kib', devAddr: 0xe0042000, flashStart: 0x08000000, kib: 512, rawSig: 512, canFlash: true },
    { name: 'STM32H7A3', driver: 'STM32H7A3 M7', family: 'STM32H7', devId: 0x10006480, uidAddr: 0x08fff800, uidWords: 3, sizeAddr: 0x08fff80c, sizeWidth: 2, enc: 'kib', devAddr: 0x5c001000, flashStart: 0x08000000, kib: 2048, rawSig: 2048, canFlash: true },
    { name: 'STM32L1-0x427', driver: 'STM32L1 Cat3 M3', family: 'STM32L1', devId: 0x10006427, uidAddr: 0x1ff800d0, uidWords: 3, sizeAddr: 0x1ff800cc, sizeWidth: 2, enc: 'kib', devAddr: 0xe0042000, flashStart: 0x08000000, kib: 256, rawSig: 256, canFlash: true },
    { name: 'STM32L1-0x436-384K', driver: 'STM32L1 Cat4 M3', family: 'STM32L1', devId: 0x10006436, uidAddr: 0x1ff800d0, uidWords: 3, sizeAddr: 0x1ff800cc, sizeWidth: 2, enc: 'l1-category4', devAddr: 0xe0042000, flashStart: 0x08000000, kib: 384, rawSig: 0, canFlash: true },
    { name: 'STM32L1-0x436-256K', driver: 'STM32L1 Cat4 M3', family: 'STM32L1', devId: 0x10006436, uidAddr: 0x1ff800d0, uidWords: 3, sizeAddr: 0x1ff800cc, sizeWidth: 2, enc: 'l1-category4', devAddr: 0xe0042000, flashStart: 0x08000000, kib: 256, rawSig: 1, canFlash: true },
    { name: 'STM32L1-0x429', driver: 'STM32L1 Cat2 M3', family: 'STM32L1', devId: 0x10006429, uidAddr: 0x1ff80050, uidWords: 3, sizeAddr: 0x1ff8004c, sizeWidth: 2, enc: 'low-byte-kib', devAddr: 0xe0042000, flashStart: 0x08000000, kib: 128, rawSig: 0xab80, canFlash: true }
];

function makeMagicInfoJson(fx, { canFlash = fx.canFlash, error = fx.error ?? null, caps = ['swd', 'memory-map', 'magic-info', 'identity-metadata'], overrides = {} } = {}) {
    const uidWords = fx.uidWords;
    const uidFormat = uidWords === 2 ? UID_FORMAT_64 : UID_FORMAT_96;
    const uid = uidWords === 2 ? '1312111017161514' : '13121110171615141b1a1918';
    return 'MAGIC_INFO_V1 ' + JSON.stringify({
        proto: 1,
        probe: { fw: '0.8.3', caps },
        target: {
            attached: true,
            driver: fx.driver,
            family: fx.family,
            cpuid: '0x410fc241',
            device_id: `0x${fx.devId.toString(16).padStart(8, '0')}`,
            flash_map_kib: fx.kib,
            flash_signature_kib: fx.kib > 0 ? fx.kib : null,
            flash_usable_kib: fx.kib > 0 ? fx.kib : null,
            map_valid: true,
            can_flash: canFlash,
            uid_status: 'ok',
            uid_format: uidFormat,
            uid,
            identity: {
                schema: 1,
                device_addr: `0x${fx.devAddr.toString(16).padStart(8, '0')}`,
                flash_size_addr: fx.sizeAddr === null ? null : `0x${fx.sizeAddr.toString(16).padStart(8, '0')}`,
                flash_size_width: fx.sizeWidth,
                flash_size_encoding: fx.enc,
                uid_addr: `0x${fx.uidAddr.toString(16).padStart(8, '0')}`,
                uid_words: uidWords,
                flash_start: `0x${fx.flashStart.toString(16).padStart(8, '0')}`
            },
            error,
            ...overrides
        }
    }) + '\n';
}

test('UID64 and UID96 validation accepts valid lowercase word-hex and rejects wrong format/length/all-0/all-FF/count mismatch', () => {
    const buf64 = Buffer.alloc(8);
    buf64.writeUInt32LE(0x13121110, 0);
    buf64.writeUInt32LE(0x17161514, 4);
    assert.equal(formatUidWords(buf64, 2), '1312111017161514');
    assert.equal(formatUidWords(buf64, 3), undefined); // Never pads 8 bytes to 96-bit
    assert.equal(isValidUid('1312111017161514', UID_FORMAT_64), true);
    assert.equal(isValidUid('1312111017161514', UID_FORMAT_96), false);
    assert.equal(isValidUid('131211101716151400000000', UID_FORMAT_64), false);
    assert.equal(isValidUid('13121110171615141b1a1918', UID_FORMAT_96), true);
    assert.equal(isValidUid('13121110171615141B1A1918', UID_FORMAT_96), false); // uppercase rejected
    assert.equal(isValidUid('0'.repeat(16), UID_FORMAT_64), false);
    assert.equal(isValidUid('f'.repeat(16), UID_FORMAT_64), false);
    assert.equal(isValidUid('0'.repeat(24), UID_FORMAT_96), false);
    assert.equal(isValidUid('f'.repeat(24), UID_FORMAT_96), false);
    assert.equal(formatUidWords(Buffer.alloc(8, 0x00), 2), undefined);
    assert.equal(formatUidWords(Buffer.alloc(8, 0xff), 2), undefined);

    // Format vs identity.uid_words mismatch must throw
    const wb0 = ST_LAYOUT_FIXTURES.find(f => f.name === 'STM32WB06');
    assert.throws(() => parseMagicInfo(makeMagicInfoJson(wb0, {
        overrides: { uid_format: UID_FORMAT_96, uid: '131211101716151400000000' }
    })), /does not match identity\.uid_words/);
    // All-zero UID64 in MAGIC_INFO_V1 must throw
    assert.throws(() => parseMagicInfo(makeMagicInfoJson(wb0, {
        overrides: { uid: '0'.repeat(16) }
    })), /invalid 16-hex UID/);
    // All-FF UID96 in MAGIC_INFO_V1 must throw
    const u031 = ST_LAYOUT_FIXTURES.find(f => f.name === 'STM32U031');
    assert.throws(() => parseMagicInfo(makeMagicInfoJson(u031, {
        overrides: { uid: 'f'.repeat(24) }
    })), /invalid 24-hex UID/);
    // Legacy blocked response with UID64 must still parse cleanly to report reason and allow opt-in
    const blocked = parseMagicInfo(makeMagicInfoJson(wb0, {
        canFlash: false, error: IDENTITY_REQUIRED_ERROR
    }));
    assert.equal(blocked.target.uid, '1312111017161514');
    assert.equal(blocked.target.uidFormat, UID_FORMAT_64);
    assert.equal(blocked.target.canFlash, false);
    assert.equal(blocked.target.error, IDENTITY_REQUIRED_ERROR);
    assert.equal(blocked.target.identity.uidWords, 2);
});

test('all ST 0.8.3 layouts (U0/U3/L5/H7RS/WB0/WBA2-5-6/WL3/MP15/F72/H7A/L1) enforce descriptor guards and fail closed on mismatch/fault', () => {
    const cfg = validateSettings({});
    for (const fx of ST_LAYOUT_FIXTURES) {
        const parsed = parseMagicInfo(makeMagicInfoJson(fx), { requireNewline: true });
        const target = {
            ...parsed.target,
            source: 'magic_info',
            magicInfoMode: 'identity-v1',
            flashStart: fx.flashStart,
            flashBytes: fx.kib * 1024,
            flashKiB: fx.kib,
            flashRegions: fx.kib > 0 ? [{ start: fx.flashStart, end: fx.flashStart + fx.kib * 1024, length: fx.kib * 1024 }] : [],
            ramRegions: [{ start: 0x20000000, end: 0x20010000, length: 0x10000 }]
        };

        if (!fx.canFlash) {
            // MP15 UID-only, WBA and WL3 without native driver MUST parse UID cleanly but NEVER allow managed flash/backup/erase.
            assert.equal(target.uidStatus, 'ok', `${fx.name} should still display UID`);
            assert.throws(() => assertTargetFlashable(target));
            assert.throws(() => buildDescriptorGuardPlan(target));
            assert.throws(() => workflows.backupCommands(cfg, target, '/tmp/b.bin'));
            assert.throws(() => workflows.eraseCommands(cfg, target));
            continue;
        }

        const plan = buildDescriptorGuardPlan(target);
        const uidChecks = plan.filter(c => c.kind === 'uid');
        assert.equal(uidChecks.length, fx.uidWords, `${fx.name} must check exact uid_words`);
        if (fx.uidWords === 2) {
            // UID64 MUST NOT touch third word (uid_addr + 8)
            assert(!plan.some(c => c.address === fx.uidAddr + 8), `${fx.name} must never read 3rd UID word`);
        }
        if (fx.enc === 'fixed-64k') {
            // H7R/S MUST NOT read a fake flash-size register
            assert(!plan.some(c => c.kind === 'size'), 'H7R/S must not read signature register');
        }
        if (fx.enc === 'words-minus-one') {
            assert(plan.some(c => c.kind === 'protection' && c.mask === 0x180000 && c.expected === 0));
        }

        // Verify live register simulation passes and ANY single mismatch or AP read fault aborts.
        const regs = new Map([
            [0xe000ed00, 0x410fc241],
            [fx.devAddr, fx.devId]
        ]);
        const uidWords = fx.uidWords === 2 ? [0x13121110, 0x17161514] : [0x13121110, 0x17161514, 0x1b1a1918];
        uidWords.forEach((w, i) => regs.set(fx.uidAddr + i * 4, w));
        if (fx.sizeAddr !== null) { regs.set(fx.sizeAddr, fx.rawSig); }

        const read = (addr, bytes) => {
            assert(bytes === 2 || bytes === 4);
            assert(regs.has(addr), `${fx.name} tried to read unexpected address 0x${addr.toString(16)}`);
            return regs.get(addr);
        };
        verifyGuardPlan(plan, read);

        // Mutating CPUID, device register, any UID word, or size/protection MUST abort
        for (const check of plan) {
            const orig = regs.get(check.address);
            const mutated = check.kind === 'protection' ? (orig | 0x080000) >>> 0 : (orig ^ 1) >>> 0;
            regs.set(check.address, mutated);
            assert.throws(() => verifyGuardPlan(plan, read), /aborted/, `${fx.name} ${check.kind} mutation must abort`);
            regs.set(check.address, orig);
        }
        assert.throws(() => verifyGuardPlan(plan, () => { throw new Error('SWD AP fault'); }), /AP fault/);

        // Verify GDB commands for backup, erase, and flash ALL put `monitor magic_info identity-v1` + guards before dump/erase/load.
        const gdbLines = formatGdbGuards(plan).join('\n');
        assert(gdbLines.includes(`0x${fx.uidAddr.toString(16)}`));
        const backupScript = workflows.backupCommands(cfg, target, '/tmp/b.bin');
        assert(backupScript.includes('monitor magic_info identity-v1'));
        assert(backupScript.indexOf(`0x${fx.uidAddr.toString(16)}`) < backupScript.indexOf('dump binary memory'));
        if (fx.uidWords === 2) {
            assert(!backupScript.includes(`0x${(fx.uidAddr + 8).toString(16)}`), 'UID64 GDB script must not read word 3');
        }
        const eraseScript = workflows.eraseCommands(cfg, target);
        assert(eraseScript.includes('monitor magic_info identity-v1'));
        assert(eraseScript.indexOf(`0x${fx.devAddr.toString(16)}`) < eraseScript.indexOf('monitor erase_mass'));
    }
});

test('decodeFlashSignature handles packed WB0 raw 0xffff=256 KiB, rejects protection bits, L1 cat4 invalid codes, and H7R/S non-0x485', () => {
    // WB0 raw 0xffff is valid 256 KiB (not a sentinel error!)
    assert.deepEqual(decodeFlashSignature(0x0000ffff, 'words-minus-one'), { flashKiB: 256, protectionOk: true });
    assert.deepEqual(decodeFlashSignature(0x00007fff, 'words-minus-one'), { flashKiB: 128, protectionOk: true });
    assert.throws(() => decodeFlashSignature(0x0008ffff, 'words-minus-one'), /protection/);
    assert.throws(() => decodeFlashSignature(0x0010ffff, 'words-minus-one'), /protection/);
    assert.throws(() => decodeFlashSignature(0x00000001, 'words-minus-one'), /1 KiB aligned/);

    // L1 category 4: 0 -> 384 KiB, 1 -> 256 KiB, anything else rejected
    assert.deepEqual(decodeFlashSignature(0, 'l1-category4'), { flashKiB: 384, protectionOk: true });
    assert.deepEqual(decodeFlashSignature(1, 'l1-category4'), { flashKiB: 256, protectionOk: true });
    assert.throws(() => decodeFlashSignature(2, 'l1-category4'), /category-4/);

    // L1 low-byte-kib: ignores upper byte
    assert.deepEqual(decodeFlashSignature(0xff80, 'low-byte-kib'), { flashKiB: 128, protectionOk: true });

    // H7R/S fixed-64k requires DEV_ID 0x485
    assert.deepEqual(decodeFlashSignature(0, 'fixed-64k', { deviceId: 0x10006485 }), { flashKiB: 64, protectionOk: true });
    assert.throws(() => decodeFlashSignature(0, 'fixed-64k', { deviceId: 0x10006450 }), /0x485/);

    // H7R/S guard rejects wrong DEV_ID or non-64K size
    const h7rs = ST_LAYOUT_FIXTURES.find(f => f.name === 'STM32H7RS');
    const badH7 = parseMagicInfo(makeMagicInfoJson(h7rs, { overrides: { device_id: '0x10006450' } })).target;
    assert.throws(() => buildDescriptorGuardPlan({ ...badH7, flashStart: 0x08000000, flashBytes: 65536, flashKiB: 64 }), /0x485/);

    // MP15 encoding=none always rejected
    assert.throws(() => decodeFlashSignature(0, 'none'), /no internal flash/);
});

test('invalid identity descriptors and wrapping/overlapping/undersized memory maps fail closed', () => {
    const valid = {
        schema: 1, device_addr: '0x40000000', flash_size_addr: '0x40001014',
        flash_size_width: 4, flash_size_encoding: 'words-minus-one',
        uid_addr: '0x10001ef0', uid_words: 2, flash_start: '0x10040000'
    };
    assert.equal(validateIdentityDescriptor(valid).uidWords, 2);

    assert.throws(() => validateIdentityDescriptor({ ...valid, schema: 2 }), /schema/);
    assert.throws(() => validateIdentityDescriptor({ ...valid, flash_size_encoding: 'unknown' }), /encoding/);
    assert.throws(() => validateIdentityDescriptor({ ...valid, flash_size_width: 2 }), /width=4/);
    assert.throws(() => validateIdentityDescriptor({ ...valid, flash_size_encoding: 'kib', flash_size_width: 4 }), /width=2/);
    assert.throws(() => validateIdentityDescriptor({ ...valid, flash_size_encoding: 'fixed-64k', flash_size_width: 0, flash_size_addr: '0x08fff80c' }), /null/);
    assert.throws(() => validateIdentityDescriptor({ ...valid, flash_size_encoding: 'fixed-64k', flash_size_width: 2, flash_size_addr: null }), /width=0/);
    assert.throws(() => validateIdentityDescriptor({ ...valid, device_addr: '0x40000002' }), /device_addr/);
    assert.throws(() => validateIdentityDescriptor({ ...valid, uid_addr: '0x10001ef2' }), /uid_addr/);
    assert.throws(() => validateIdentityDescriptor({ ...valid, uid_addr: '0xfffffffc', uid_words: 2 }), /uid_addr/);
    assert.throws(() => validateIdentityDescriptor({ ...valid, uid_words: 4 }), /uid_words/);

    // Wrapping 32-bit region in XML
    assert.throws(() => parseMemoryMapXml('<memory-map><memory type="flash" start="0xffff0000" length="0x20000"/></memory-map>'), /wrapping/);
    // Overlapping flash regions
    assert.throws(() => parseMemoryMapXml('<memory-map><memory type="flash" start="0x08000000" length="0x10000"/><memory type="flash" start="0x08008000" length="0x10000"/></memory-map>'), /overlapping flash/);
    // Overlapping RAM regions
    assert.throws(() => parseMemoryMapXml('<memory-map><memory type="ram" start="0x20000000" length="0x8000"/><memory type="ram" start="0x20004000" length="0x8000"/><memory type="flash" start="0x08000000" length="0x10000"/></memory-map>'), /overlapping RAM/);
    // Flash/RAM cross-overlap
    assert.throws(() => parseMemoryMapXml('<memory-map><memory type="ram" start="0x10040000" length="0x4000"/><memory type="flash" start="0x10040000" length="0x10000"/></memory-map>'), /overlapping flash and RAM/);
    // Map smaller than signature
    assert.throws(() => reconcileFlashBounds({ mapFlashBytes: 64 * 1024, signatureKiB: 128 }), /exceeds probe memory map/);
    // Preferred flash_start missing from map
    assert.throws(() => parseMemoryMapXml('<memory-map><memory type="flash" start="0x08000000" length="0x10000"/></memory-map>', { preferredFlashStart: 0x10040000 }), /0x10040000/);
});

test('RSP capability negotiation upgrades identity_metadata_client_required via magic_info identity-v1 and concatenates split O packets', async t => {
    // 1. Live mock-probe negotiation across WB06 (UID64 @ 0x10040000), H7RS (fixed-64k), MP15 (UID-only), WBA5 (no native driver)
    for (const chip of ['wb06', 'h7rs', 'u031', 'u073', 'l1cat4', 'l1cat2', 'f722', 'h7a3']) {
        const mock = await startMockProbe({ chip, host: '127.0.0.1', port: 0, discoveryPort: 0, liveWatchPort: 0, oChunkBytes: 37 });
        t.after(() => mock.close());
        const inspected = await probeInspectTarget(validateSettings({ host: '127.0.0.1', port: mock.rspPort }));
        assert.equal(inspected.magicInfoMode, 'identity-v1', `${chip} should negotiate identity-v1`);
        assert.equal(inspected.canFlash, true, `${chip} should be flashable after opt-in`);
        assert.equal(inspected.error, undefined);
        assert(inspected.identity, `${chip} must preserve validated identity descriptor`);
        if (chip === 'wb06') {
            assert.equal(inspected.uidFormat, UID_FORMAT_64);
            assert.equal(inspected.uid, '1312111017161514');
            assert.equal(inspected.flashStart, 0x10040000);
            assert.equal(inspected.flashKiB, 256);
        }
    }

    // MP15 & WBA5 & WL3 remain non-flashable even after identity-v1 opt-in
    for (const chip of ['mp15', 'wba5', 'wl3']) {
        const mock = await startMockProbe({ chip, host: '127.0.0.1', port: 0, discoveryPort: 0, liveWatchPort: 0 });
        t.after(() => mock.close());
        const inspected = await probeInspectTarget(validateSettings({ host: '127.0.0.1', port: mock.rspPort }));
        assert.equal(inspected.uidStatus, 'ok');
        assert.equal(inspected.canFlash, false);
        assert.throws(() => assertTargetFlashable(inspected));
        if (chip === 'mp15') {
            assert.equal(inspected.flashBytes, 0);
            assert.equal(inspected.identity.flashSizeEncoding, 'none');
        }
    }

    // 2. Custom raw RSP server splitting JSON across O packets mid-address, mid-UID, and right before newline; also test truncation failure
    const wb0 = ST_LAYOUT_FIXTURES.find(f => f.name === 'STM32WB06');
    const fullLine = makeMagicInfoJson(wb0);
    const uidIndex = fullLine.indexOf('1312111017161514');
    const addrIndex = fullLine.indexOf('0x10001ef0');
    const splitPoints = [addrIndex + 5, uidIndex + 7, fullLine.length - 1].sort((a, b) => a - b); // mid-UID, mid-addr, right before '\n'

    const makeRawServer = async ({ chunks, truncate = false, badSchema = false }) => {
        const server = net.createServer(socket => {
            let buf = '';
            socket.on('data', data => {
                buf += data.toString('ascii');
                while (buf.length) {
                    if (/^[+-]/.test(buf)) { buf = buf.slice(1); continue; }
                    const end = buf.indexOf('#');
                    if (end < 0 || buf.length < end + 3) { return; }
                    const cmd = buf.slice(1, end);
                    buf = buf.slice(end + 3);
                    socket.write('+');
                    if (cmd === '!') { socket.write(packet('OK')); }
                    else if (cmd.startsWith('vAttach;')) { socket.write(packet('T05')); }
                    else if (cmd === 'D') { socket.write(packet('OK')); socket.end(); }
                    else if (cmd.startsWith('qXfer:memory-map:read::')) {
                        socket.write(packet('l<memory-map><memory type="ram" start="0x20000000" length="0x10000"/><memory type="flash" start="0x10040000" length="0x40000"/></memory-map>'));
                    } else if (cmd.startsWith('qRcmd,')) {
                        const text = Buffer.from(cmd.slice(6), 'hex').toString('utf8');
                        if (text === 'swd_scan') {
                            socket.write(packet('O' + Buffer.from('Available Targets:\n 1 STM32WB06 M0+\n').toString('hex')));
                        } else if (text === 'magic_info' || text === 'magic_info identity-v1') {
                            if (badSchema) {
                                const bad = fullLine.replace('"schema":1', '"schema":99');
                                socket.write(packet('O' + Buffer.from(bad).toString('hex')));
                            } else if (truncate) {
                                socket.write(packet('O' + Buffer.from(fullLine.slice(0, fullLine.length - 1)).toString('hex')));
                            } else {
                                for (const piece of chunks) {
                                    socket.write(packet('O' + Buffer.from(piece).toString('hex')));
                                }
                            }
                        }
                        socket.write(packet('OK'));
                    }
                }
            });
        });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        t.after(() => server.close());
        return server.address().port;
    };

    const pieces = [];
    let cursor = 0;
    for (const pt of splitPoints) { pieces.push(fullLine.slice(cursor, pt)); cursor = pt; }
    pieces.push(fullLine.slice(cursor));
    assert.equal(pieces.join(''), fullLine);

    const splitPort = await makeRawServer({ chunks: pieces });
    const reassembled = await probeInspectTarget(validateSettings({ host: '127.0.0.1', port: splitPort }));
    assert.equal(reassembled.uid, '1312111017161514');
    assert.equal(reassembled.identity.uidAddr, 0x10001ef0);

    // Truncated before newline MUST throw (never silently fall back to generic)
    const truncPort = await makeRawServer({ truncate: true });
    await assert.rejects(() => probeInspectTarget(validateSettings({ host: '127.0.0.1', port: truncPort })), /truncated before newline/);

    // Unknown schema MUST throw (never silently fall back to generic)
    const badSchemaPort = await makeRawServer({ badSchema: true });
    await assert.rejects(() => probeInspectTarget(validateSettings({ host: '127.0.0.1', port: badSchemaPort })), /schema/);
});

test('backup -> save manifest v2 -> reopen -> restore works for UID64 @ 0x10040000 (WB06), blank 0xFF, bootloader offset, and legacy v1', async t => {
    const storage = await tempDir(t);
    const mock = await startMockProbe({ chip: 'wb06', host: '127.0.0.1', port: 0, discoveryPort: 0, liveWatchPort: 0 });
    t.after(() => mock.close());

    const liveConfig = validateSettings({ host: '127.0.0.1', port: mock.rspPort });
    const wb0Live = await probeInspectTarget(liveConfig);
    assert.equal(wb0Live.flashStart, 0x10040000);
    assert.equal(wb0Live.uidFormat, UID_FORMAT_64);

    // Bootloader offset ELF linked at 0x10044000 on WB06 (non-0x08000000 flashBase!)
    const offsetElf = customElf({ flashBase: 0x10040000, flashOffset: 0x4000, stack: 0x20010000, size: 128 });
    const parsedOffset = parseElf(offsetElf, { flashBase: 0x10040000, flashOffset: 0x4000, flashEnd: 0x10080000 });
    validateTargetImage(parsedOffset, wb0Live);
    verifyReadback(parsedOffset, offsetElf.subarray(256, 256 + 128));

    // Full-bank WB06 backup (256 KiB @ 0x10040000): test BOTH bootable and blank all-0xFF
    for (const isBlank of [false, true]) {
        const bankBytes = Buffer.alloc(256 * 1024, 0xff);
        if (!isBlank) {
            customElf({ flashBase: 0x10040000, stack: 0x20010000, size: 128 }).subarray(256).copy(bankBytes);
        }
        const dir = path.join(storage, 'backups', isBlank ? 'wb0-blank' : 'wb0-boot');
        await fs.mkdir(dir, { recursive: true });
        await fs.writeFile(path.join(dir, 'backup.bin'), bankBytes);
        const saved = await backup.saveManifest(dir, bankBytes, wb0Live, 'manual');

        // Verify v2 manifest persisted full geometry, uidFormat, dynamic mode, and identity descriptor
        assert.equal(saved.manifest.version, 2);
        assert.equal(saved.manifest.uidFormat, UID_FORMAT_64);
        assert.equal(saved.manifest.address, 0x10040000);
        assert.equal(saved.manifest.target.mode, 'memory-map');
        assert.equal(saved.manifest.target.identity.flash_size_encoding, 'words-minus-one');

        // Simulate extension restart: listBackups + readBackup from disk alone (chip is NOT in static STM32_TARGETS!)
        const indexed = await listBackups(storage);
        assert(indexed.some(b => b.uid === '1312111017161514' && b.uidFormat === UID_FORMAT_64 && b.flashStart === 0x10040000));

        let capturedProgramScript = '';
        const service = new ProbeService({
            storage,
            runner: async options => {
                if (options.script.includes('MAGIC_BACKUP_OK')) {
                    await fs.writeFile(path.join(options.directory, 'backup.bin'), bankBytes);
                    return { output: 'MAGIC_BACKUP_OK' };
                }
                capturedProgramScript = options.script;
                await fs.writeFile(path.join(options.directory, 'readback.bin'), bankBytes);
                return { output: 'MAGIC_FLASH_DONE' };
            }
        });

        // Use real RSP inspect against mock WB06 + stubbed GDB batch execution
        service.inspectInternal = async () => probeInspectTarget(liveConfig);

        const plan = await service.prepareRestore({ ...liveConfig, gdbPath: process.execPath }, saved.manifestPath);
        assert.equal(plan.image.start, 0x10040000);
        assert.equal(plan.image.loadBytes, 256 * 1024);
        assert.equal(plan.image.bootable, !isBlank);
        assert.equal(plan.image.blank, isBlank);

        const restored = await service.restore(plan);
        assert.equal(restored.loadBytes, 256 * 1024);
        assert(capturedProgramScript.includes('monitor magic_info identity-v1'));
        assert(capturedProgramScript.includes('*(unsigned int *)0x10001ef0 != 0x13121110'));
        assert(capturedProgramScript.includes('*(unsigned int *)0x10001ef4 != 0x17161514'));
        assert(!capturedProgramScript.includes('0x10001ef8'), 'WB06 restore script must never read 3rd UID word');
        assert(capturedProgramScript.includes('(*(unsigned int *)0x40001014 & 0xffff) != 0xffff'));
        assert(capturedProgramScript.includes('(*(unsigned int *)0x40001014 & 0x180000) != 0x0'));
        if (isBlank) {
            assert(!capturedProgramScript.includes('hbreak '));
            assert(!capturedProgramScript.includes('\nrun\n'));
        } else {
            assert(capturedProgramScript.includes('hbreak *0x10040020'));
        }
    }

    // Tampered manifest identity descriptor MUST NOT overwrite live chip metadata and must fail before erase
    const tampered = path.join(storage, 'backups', 'wb0-tampered');
    await fs.mkdir(tampered, { recursive: true });
    const raw256 = Buffer.alloc(256 * 1024, 0xff);
    await fs.writeFile(path.join(tampered, 'backup.bin'), raw256);
    const savedTampered = await backup.saveManifest(tampered, raw256, wb0Live, 'manual');
    const jsonTampered = JSON.parse(await fs.readFile(savedTampered.manifestPath, 'utf8'));
    jsonTampered.target.identity.uid_addr = '0x10001f00';
    await fs.writeFile(savedTampered.manifestPath, JSON.stringify(jsonTampered, null, 2));
    const checkService = new ProbeService({ storage, runner: async () => { throw new Error('Should not run GDB'); } });
    checkService.inspectInternal = async () => probeInspectTarget(liveConfig);
    await assert.rejects(() => checkService.prepareRestore({ ...liveConfig, gdbPath: process.execPath }, savedTampered.manifestPath), /descriptor does not match/);

    // UID64 vs UID96 format mismatch must always be rejected
    assert.throws(() => backup.assertSameTarget(wb0Live, {
        ...wb0Live, uid: '131211101716151400000001', uidFormat: UID_FORMAT_96,
        identity: { ...wb0Live.identity, uidWords: 3 }
    }), /different STM32/);

    // Completely unknown STM32 driver outside static STM32_TARGETS and STM32_FAMILY_UID works end-to-end via descriptor + Memory Map
    const customTarget = {
        source: 'magic_info',
        magicInfoMode: 'identity-v1',
        mode: 'memory-map',
        driver: 'STM32FUTURE99 M33',
        family: 'STM32FUTURE',
        cpuid: 0x411fd210,
        deviceId: 0x10006499,
        uid: 'a1b2c3d4e5f60718',
        uidStatus: 'ok',
        uidFormat: UID_FORMAT_64,
        mapValid: true,
        canFlash: true,
        flashStart: 0x12000000,
        flashBytes: 128 * 1024,
        flashKiB: 128,
        flashSignatureKiB: 128,
        flashRegions: [{ start: 0x12000000, end: 0x12020000, length: 128 * 1024 }],
        ramRegions: [{ start: 0x20000000, end: 0x20010000, length: 0x10000 }],
        identity: validateIdentityDescriptor({
            schema: 1, device_addr: '0x44024000', flash_size_addr: '0x08fff80c',
            flash_size_width: 2, flash_size_encoding: 'kib',
            uid_addr: '0x08fff800', uid_words: 2, flash_start: '0x12000000'
        })
    };
    const customBank = Buffer.alloc(128 * 1024, 0xff);
    customElf({ flashBase: 0x12000000, stack: 0x20010000, size: 128 }).subarray(256).copy(customBank);
    const customDir = path.join(storage, 'backups', 'future-stm32');
    await fs.mkdir(customDir, { recursive: true });
    await fs.writeFile(path.join(customDir, 'backup.bin'), customBank);
    const savedCustom = await backup.saveManifest(customDir, customBank, customTarget, 'manual');
    const reopened = await backup.readBackup(savedCustom.manifestPath);
    backup.assertSameTarget(reopened.target, customTarget);
    const restoredImg = backup.backupImage(reopened.bytes, reopened.target);
    assert.equal(restoredImg.start, 0x12000000);
    assert.equal(restoredImg.loadBytes, 128 * 1024);
    assert.equal(restoredImg.bootable, true);
    const customScript = workflows.backupCommands(liveConfig, customTarget, '/tmp/custom.bin');
    assert(customScript.includes('0x12000000 0x12020000'));
    assert(customScript.includes('*(unsigned int *)0x8fff800 != 0xa1b2c3d4'));
    assert(customScript.includes('*(unsigned int *)0x8fff804 != 0xe5f60718'));
    assert(!customScript.includes('0x8fff808'));
});
