/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const backup = require('../src/core/backup');
const { ProbeService } = require('../src/probe/probe-service');
const { parseElf } = require('../src/core/elf');
const { elfFixture, target, inspection } = require('./helpers');

function bank(chip = target) {
    const bytes = Buffer.alloc(chip.flashKiB * 1024, 0xff);
    elfFixture().subarray(256).copy(bytes);
    return bytes;
}

async function temporary(t) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'magic-backup-test-'));
    t.after(() => {
        assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir()));
        assert(path.basename(directory).startsWith('magic-backup-test-'));
        return fs.rm(directory, { recursive: true, force: true });
    });
    return directory;
}

async function savedSource(t) {
    const storage = await temporary(t);
    const bytes = bank();
    await fs.writeFile(path.join(storage, 'backup.bin'), bytes);
    return { storage, bytes, ...await backup.saveManifest(storage, bytes, target, 'manual') };
}

test('managed backups check format, bank size, checksum and factory UID', () => {
    const bytes = bank();
    const manifest = backup.createManifest(bytes, target, 'manual');
    assert.equal(manifest.version, 2);
    assert.equal(backup.validateBackup(manifest, bytes), manifest);
    assert.throws(() => backup.validateBackup({ ...manifest, version: 99 }, bytes), /Unsupported/);
    // Legacy v1 manifest (0.3–0.8.2) must continue validating cleanly without changing UID or checksum.
    const legacyV1 = {
        format: 'magic-stm32-flash-backup', version: 1, createdAt: manifest.createdAt, reason: 'manual',
        address: 0x08000000, length: bytes.length, sha256: manifest.sha256,
        target: { cpuid: target.cpuid, deviceId: target.deviceId, flashKiB: target.flashKiB, uid: target.uid }
    };
    assert.equal(backup.validateBackup(legacyV1, bytes), legacyV1);
    assert.throws(() => backup.validateBackup(manifest, bytes.subarray(1)), /length/);
    const corrupt = Buffer.from(bytes); corrupt[1234] ^= 1;
    assert.throws(() => backup.validateBackup(manifest, corrupt), /checksum/);
    for (const uid of ['0'.repeat(24), 'f'.repeat(24), 'abc', '12345678\nload bad']) {
        assert.throws(() => backup.createManifest(bytes, { ...target, uid }, 'manual'), /UID/);
    }
    assert.throws(() => backup.assertSameTarget(target, { ...target, uid: '112233445566778899aabbcc' }), /different STM32/);
    assert.throws(() => backup.assertSameTarget(target, { ...target, flashKiB: 128 }), /different STM32/);
});

test('restore ELF covers every byte of 64/128 KiB banks, allows blank 0xFF and non-bootable dumps, and still enforces UID and size', () => {
    for (const flashKiB of [64, 128]) {
        const chip = { ...target, flashKiB };
        const bytes = bank(chip);
        const image = backup.backupImage(bytes, chip);
        assert.equal(image.loadBytes, bytes.length);
        assert.equal(image.segments.length, 1);
        assert.equal(image.bootable, true);
        assert.equal(image.blank, false);
        assert(Number.isSafeInteger(image.resetAddress));
        assert(image.buffer.subarray(image.segments[0].fileOffset).equals(bytes));

        // Non-bootable dump (invalid reset vector / SP) must be restorable while keeping UID/size checks.
        const nonBootable = Buffer.from(bytes);
        nonBootable.writeUInt32LE(0xffffffff, 4);
        const nbImage = backup.backupImage(nonBootable, chip);
        assert.equal(nbImage.loadBytes, nonBootable.length);
        assert.equal(nbImage.bootable, false);
        assert.equal(nbImage.blank, false);
        assert.equal(nbImage.resetAddress, undefined);
        assert(nbImage.buffer.subarray(nbImage.segments[0].fileOffset).equals(nonBootable));
        // Normal ELF flashing (default parseElf without allowNonBootable) must still reject it.
        assert.throws(() => parseElf(nbImage.buffer), /reset vector/);

        // Completely blank erased chip (all 0xFF) must also be restorable.
        const blankBytes = Buffer.alloc(flashKiB * 1024, 0xff);
        const blankImage = backup.backupImage(blankBytes, chip);
        assert.equal(blankImage.loadBytes, blankBytes.length);
        assert.equal(blankImage.bootable, false);
        assert.equal(blankImage.blank, true);
        assert.equal(blankImage.resetAddress, undefined);
        assert(blankImage.buffer.subarray(blankImage.segments[0].fileOffset).equals(blankBytes));

        // UID and flash size enforcement must still fail closed even for blank backups.
        assert.throws(() => backup.backupImage(blankBytes, { ...chip, uid: 'f'.repeat(24) }), /UID/);
        assert.throws(() => backup.backupImage(blankBytes.subarray(0, 4096), chip), /length/);
    }
});

test('raw legacy backups and corrupt manifests are refused before accessing a target', async t => {
    const source = await savedSource(t);
    await assert.rejects(backup.readBackup(path.join(source.storage, 'backup.bin')), /Legacy raw BIN/);
    const corrupt = Buffer.from(source.bytes); corrupt[1000] ^= 1;
    await fs.writeFile(path.join(source.storage, 'backup.bin'), corrupt);
    let calls = 0;
    const service = new ProbeService({ storage: source.storage, runner: async () => { calls++; } });
    await assert.rejects(service.prepareRestore({ gdbPath: process.execPath }, source.manifestPath), /checksum/);
    assert.equal(calls, 0);
});

test('restore checks same chip, snapshots the source, saves rollback before load and verifies the whole bank', async t => {
    const source = await savedSource(t);
    let loads = 0;
    const service = new ProbeService({ storage: source.storage, runner: async options => {
        if (options.script.includes('MAGIC_INSPECT_OK')) { return { output: inspection }; }
        if (options.script.includes('MAGIC_BACKUP_OK')) {
            await fs.writeFile(path.join(options.directory, 'backup.bin'), bank());
            return { output: 'MAGIC_BACKUP_OK' };
        }
        loads++;
        const rollback = await backup.readBackup(path.join(options.directory, 'backup.json'));
        assert.equal(rollback.manifest.reason, 'before-restore');
        const image = parseElf(await fs.readFile(path.join(options.directory, 'image.elf')));
        assert.equal(image.loadBytes, 65536);
        assert(image.buffer.subarray(image.segments[0].fileOffset).equals(source.bytes));
        await fs.writeFile(path.join(options.directory, 'readback.bin'), source.bytes);
        return { output: 'MAGIC_FLASH_DONE' };
    } });
    const plan = await service.prepareRestore({ gdbPath: process.execPath }, source.manifestPath);
    const result = await service.restore(plan);
    assert.equal(loads, 1);
    assert.equal(result.loadBytes, 65536);
    assert.notEqual(result.manifestPath, source.manifestPath);
    const other = new ProbeService({ storage: source.storage,
        runner: async () => ({ output: inspection.replace(target.uid, '112233445566778899aabbcc') }) });
    await assert.rejects(other.prepareRestore({ gdbPath: process.execPath }, source.manifestPath), /different STM32/);
});

test('changed source and incomplete backup never invoke load; interrupted load leaves a valid recovery manifest', async t => {
    const source = await savedSource(t);
    let mode = 'inspect', loads = 0;
    const service = new ProbeService({ storage: source.storage, runner: async options => {
        if (options.script.includes('MAGIC_INSPECT_OK')) { return { output: inspection }; }
        if (options.script.includes('MAGIC_BACKUP_OK')) {
            await fs.writeFile(path.join(options.directory, 'backup.bin'), mode === 'short' ? Buffer.alloc(10) : bank());
            return { output: 'MAGIC_BACKUP_OK' };
        }
        loads++;
        await backup.readBackup(path.join(options.directory, 'backup.json'));
        throw new Error('Wi-Fi lost during load');
    } });
    const plan = await service.prepareRestore({ gdbPath: process.execPath }, source.manifestPath);
    const changed = Buffer.from(source.bytes); changed[200] ^= 1;
    await fs.writeFile(path.join(source.storage, 'backup.bin'), changed);
    await assert.rejects(service.restore(plan), /checksum/);
    assert.equal(loads, 0);
    await fs.writeFile(path.join(source.storage, 'backup.bin'), source.bytes);
    mode = 'short';
    await assert.rejects(service.restore(plan), /backup size/);
    assert.equal(loads, 0);
    mode = 'interrupt';
    await assert.rejects(service.restore(plan), /Wi-Fi lost during load.*Recovery backup:/);
    assert.equal(loads, 1);
    assert.equal(service.busy, undefined);
});

test('cancellation between backup and programming stops load; a full-bank readback mismatch fails restore', async t => {
    const source = await savedSource(t);
    let cancel = true, loads = 0;
    const service = new ProbeService({ storage: source.storage, runner: async options => {
        if (options.script.includes('MAGIC_INSPECT_OK')) { return { output: inspection }; }
        if (options.script.includes('MAGIC_BACKUP_OK')) {
            await fs.writeFile(path.join(options.directory, 'backup.bin'), bank());
            if (cancel) { service.cancel(); }
            return { output: 'MAGIC_BACKUP_OK' };
        }
        loads++;
        const wrong = Buffer.from(source.bytes); wrong[65535] ^= 1;
        await fs.writeFile(path.join(options.directory, 'readback.bin'), wrong);
        return { output: 'MAGIC_FLASH_DONE' };
    } });
    const plan = await service.prepareRestore({ gdbPath: process.execPath }, source.manifestPath);
    await assert.rejects(service.restore(plan), /cancelled/);
    assert.equal(loads, 0);
    cancel = false;
    await assert.rejects(service.restore(plan), /readback mismatch.*Recovery backup:/);
    assert.equal(loads, 1);
});

test('end-to-end restore of a blank all-0xFF backup checks UID/size, skips hbreak/run, and verifies full bank', async t => {
    const storage = await temporary(t);
    const blankBytes = Buffer.alloc(target.flashKiB * 1024, 0xff);
    await fs.writeFile(path.join(storage, 'backup.bin'), blankBytes);
    const saved = await backup.saveManifest(storage, blankBytes, target, 'before-flash');

    let programScript = '';
    const service = new ProbeService({ storage, runner: async options => {
        if (options.script.includes('MAGIC_INSPECT_OK')) { return { output: inspection }; }
        if (options.script.includes('MAGIC_BACKUP_OK')) {
            await fs.writeFile(path.join(options.directory, 'backup.bin'), bank());
            return { output: 'MAGIC_BACKUP_OK' };
        }
        programScript = options.script;
        const elf = parseElf(await fs.readFile(path.join(options.directory, 'image.elf')), { allowNonBootable: true });
        assert.equal(elf.loadBytes, 65536);
        assert(elf.buffer.subarray(elf.segments[0].fileOffset).equals(blankBytes));
        await fs.writeFile(path.join(options.directory, 'readback.bin'), blankBytes);
        return { output: 'MAGIC_FLASH_DONE' };
    } });

    const plan = await service.prepareRestore({ gdbPath: process.execPath }, saved.manifestPath);
    assert.equal(plan.image.bootable, false);
    assert.equal(plan.image.blank, true);
    const result = await service.restore(plan);
    assert.equal(result.loadBytes, 65536);
    assert(programScript.includes('*(unsigned int *)0x1ffff7e8 != 0x12345678'), 'UID guard must run before load');
    assert(programScript.includes('*(unsigned short *)0x1ffff7e0 != 64'), 'flash size guard must run before load');
    assert(programScript.includes('\nload\ncompare-sections\n'));
    assert(!programScript.includes('hbreak '), 'blank restore must not set hbreak on invalid reset vector');
    assert(!programScript.includes('\nrun\n'), 'blank restore must not run erased flash');

    // Different chip UID must still be refused for blank backup restore.
    const wrongChip = new ProbeService({
        storage,
        runner: async () => ({ output: inspection.replace(target.uid, '112233445566778899aabbcc') })
    });
    await assert.rejects(wrongChip.prepareRestore({ gdbPath: process.execPath }, saved.manifestPath), /different STM32/);
});
