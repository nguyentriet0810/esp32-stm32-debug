/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const backup = require('../src/core/backup');
const { listBackups, deleteBackup, pruneBackups } = require('../src/core/backup-store');
const { elfFixture, target } = require('./helpers');

async function createSavedBackup(storage, folderName, chip, createdAt, reason = 'manual', format) {
    const dir = path.join(storage, 'backups', folderName);
    await fs.mkdir(dir, { recursive: true });
    const bytes = Buffer.alloc(chip.flashKiB * 1024, 0xff);
    elfFixture().subarray(256).copy(bytes);
    await fs.writeFile(path.join(dir, 'backup.bin'), bytes);
    const manifest = { ...backup.createManifest(bytes, chip, reason), createdAt };
    if (format) { manifest.format = format; }
    await fs.writeFile(path.join(dir, 'backup.json'), JSON.stringify(manifest, null, 2));
    return dir;
}

test('listBackups returns valid manifests sorted newest-first and ignores corrupt folders', async t => {
    const storage = await fs.mkdtemp(path.join(os.tmpdir(), 'magic-store-test-'));
    t.after(() => fs.rm(storage, { recursive: true, force: true }));

    assert.deepEqual(await listBackups(storage), []);

    await createSavedBackup(storage, 'b-old', target, '2026-11-20T10:00:00.000Z', 'before-flash', 'magic-f103-flash-backup');
    await createSavedBackup(storage, 'b-new', target, '2026-12-09T09:00:00.000Z', 'manual');
    // Corrupt directory missing backup.bin must be ignored gracefully.
    const corrupt = path.join(storage, 'backups', 'b-corrupt');
    await fs.mkdir(corrupt, { recursive: true });
    await fs.writeFile(path.join(corrupt, 'backup.json'), '{bad json');

    const items = await listBackups(storage);
    assert.equal(items.length, 2);
    assert.equal(items[0].id, 'b-new');
    assert.equal(items[0].targetName, 'STM32F103');
    assert.equal(items[1].id, 'b-old');
    assert.equal(items[1].targetName, 'STM32F103');
});

test('deleteBackup refuses paths outside backups root and pruneBackups retains latest N per chip UID', async t => {
    const storage = await fs.mkdtemp(path.join(os.tmpdir(), 'magic-prune-test-'));
    t.after(() => fs.rm(storage, { recursive: true, force: true }));

    await assert.rejects(deleteBackup(storage, storage), /outside/);
    await assert.rejects(deleteBackup(storage, path.join(storage, 'backups')), /outside/);
    await assert.rejects(deleteBackup(storage, path.join(storage, 'backups', '..', 'jobs')), /outside/);

    const chipA = target;
    const chipB = { ...target, uid: 'abcdef0123456789abcdef01' };
    await createSavedBackup(storage, 'a1', chipA, '2026-12-01T00:00:00.000Z');
    await createSavedBackup(storage, 'a2', chipA, '2026-12-02T00:00:00.000Z');
    await createSavedBackup(storage, 'a3', chipA, '2026-12-03T00:00:00.000Z');
    await createSavedBackup(storage, 'b1', chipB, '2026-12-01T00:00:00.000Z');
    await createSavedBackup(storage, 'b2', chipB, '2026-12-02T00:00:00.000Z');

    const result = await pruneBackups(storage, { keepPerChip: 1 });
    assert.equal(result.keptCount, 2);
    assert.equal(result.removedCount, 3);
    assert.equal(result.freedBytes, 3 * 65536);

    const remaining = await listBackups(storage);
    assert.deepEqual(remaining.map(item => item.id).sort(), ['a3', 'b2']);
});
