/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file backup-store.js @brief Index, delete, and prune managed STM32 flash backups safely inside globalStorage. */
const fs = require('node:fs/promises');
const path = require('node:path');
const { resolveTargetProfile } = require('./targets');

const SUPPORTED_FORMATS = new Set(['magic-flash-backup', 'magic-stm32-flash-backup', 'magic-f103-flash-backup']);
const SUPPORTED_VERSIONS = new Set([1, 2]);

function backupsRoot(storageRoot) {
    return path.resolve(storageRoot, 'backups');
}

function assertInsideBackupsRoot(storageRoot, targetDir) {
    const root = backupsRoot(storageRoot);
    const resolved = path.resolve(targetDir);
    const relative = path.relative(root, resolved);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
        throw new Error('Refused to modify a path outside the MAGIC backups directory.');
    }
    return resolved;
}

// Read manifest metadata for the sidebar without loading every flash image.
async function listBackups(storageRoot, { limit = 20 } = {}) {
    const root = backupsRoot(storageRoot);
    let entries;
    try { entries = await fs.readdir(root, { withFileTypes: true }); }
    catch (error) {
        if (error.code === 'ENOENT') { return []; }
        throw error;
    }

    const items = [];
    for (const entry of entries) {
        if (!entry.isDirectory()) { continue; }
        const directory = path.join(root, entry.name);
        const manifestPath = path.join(directory, 'backup.json');
        const backupPath = path.join(directory, 'backup.bin');
        try {
            const manifestStat = await fs.stat(manifestPath);
            if (!manifestStat.isFile() || manifestStat.size > 32768) { continue; }
            const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
            if (!manifest || !SUPPORTED_FORMATS.has(manifest.format) || !SUPPORTED_VERSIONS.has(manifest.version)) { continue; }
            if (!manifest.target || !Number.isSafeInteger(manifest.length)) { continue; }
            const chipKey = typeof manifest.target.uid === 'string'
                ? manifest.target.uid
                : `${manifest.target.driver ?? 'mcu'}-${manifest.target.cpuid ?? 0}`;
            const uidFormat = manifest.target.uidFormat ?? manifest.uidFormat ?? (typeof manifest.target.uid === 'string' ? 'stm32-u32-words-hex' : undefined);
            const binStat = await fs.stat(backupPath);
            if (!binStat.isFile() || binStat.size !== manifest.length) { continue; }
            let targetName = manifest.targetName ?? manifest.target.driver;
            if (!targetName) {
                try { targetName = resolveTargetProfile(manifest.target).name; }
                catch { targetName = 'ARM MCU'; }
            }
            items.push({
                id: entry.name,
                directory,
                manifestPath,
                backupPath,
                createdAt: manifest.createdAt,
                timestamp: Date.parse(manifest.createdAt) || 0,
                reason: manifest.reason || 'backup',
                targetName,
                flashStart: manifest.address,
                flashKiB: manifest.target.flashKiB ?? Math.round(manifest.length / 1024),
                length: manifest.length,
                uid: chipKey,
                uidFormat,
                sha256: manifest.sha256
            });
        } catch {
            // One incomplete backup must not hide the other restore points.
        }
    }

    items.sort((a, b) => b.timestamp - a.timestamp || b.id.localeCompare(a.id));
    return Number.isFinite(limit) ? items.slice(0, Math.max(0, limit)) : items;
}

// Restrict recursive deletion to managed backup directories.
async function deleteBackup(storageRoot, backupDir) {
    const resolved = assertInsideBackupsRoot(storageRoot, backupDir);
    await fs.rm(resolved, { recursive: true, force: true });
}

// The index is newest first, so retention applies independently to each UID.
async function pruneBackups(storageRoot, { keepPerChip = 5 } = {}) {
    if (!Number.isInteger(keepPerChip) || keepPerChip < 1) {
        throw new Error('keepPerChip must be an integer >= 1.');
    }
    const all = await listBackups(storageRoot, { limit: Infinity });
    const seenPerChip = new Map();
    let removedCount = 0;
    let freedBytes = 0;
    let keptCount = 0;

    for (const item of all) {
        const count = seenPerChip.get(item.uid) ?? 0;
        if (count < keepPerChip) {
            seenPerChip.set(item.uid, count + 1);
            keptCount++;
        } else {
            await deleteBackup(storageRoot, item.directory);
            removedCount++;
            freedBytes += item.length;
        }
    }
    return { removedCount, freedBytes, keptCount };
}

module.exports = { backupsRoot, listBackups, deleteBackup, pruneBackups };
