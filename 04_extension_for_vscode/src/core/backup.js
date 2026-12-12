/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file backup.js @brief Checksummed full-bank backups supporting UID64/96, identity-v1 descriptors, dynamic geometry, and v1->v2 migration. */
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { FLASH_BASE, validateStm32Target, parseElf, validateTargetImage } = require('./elf');
const { MAX_BACKUP_BYTES, hasMemoryMap, isValidStackPointer } = require('./targets');
const {
    UID_FORMAT_96,
    UID_FORMAT_64,
    isValidUid,
    uidFormatForWords,
    validateIdentityDescriptor,
    serializeIdentityDescriptor
} = require('../probe/target-info');

const FORMAT = 'magic-stm32-flash-backup';
const GENERIC_FORMAT = 'magic-flash-backup';
const LEGACY_FORMAT = 'magic-f103-flash-backup';
const SUPPORTED_FORMATS = new Set([FORMAT, GENERIC_FORMAT, LEGACY_FORMAT]);
const MANIFEST_VERSION = 2;
const SUPPORTED_VERSIONS = new Set([1, 2]);
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function normalizeRegions(regions, label) {
    if (regions === undefined) { return undefined; }
    if (!Array.isArray(regions)) { throw new Error(`Invalid backup ${label} regions.`); }
    const normalized = regions.map(r => {
        if (!r || typeof r !== 'object') { throw new Error(`Invalid backup ${label} region entry.`); }
        const start = r.start;
        const length = r.length ?? (Number.isSafeInteger(r.end) ? r.end - start : undefined);
        const end = r.end ?? (Number.isSafeInteger(length) ? start + length : undefined);
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || !Number.isSafeInteger(end) ||
            start < 0 || length <= 0 || end !== start + length || end > 0x100000000) {
            throw new Error(`Invalid backup ${label} region bounds.`);
        }
        return { start, end, length };
    }).sort((a, b) => a.start - b.start);
    for (let i = 1; i < normalized.length; i++) {
        if (normalized[i].start < normalized[i - 1].end) {
            throw new Error(`Overlapping backup ${label} regions.`);
        }
    }
    return normalized;
}

function identity(target) {
    if (!target || typeof target !== 'object') {
        throw new Error('Invalid backup target identity.');
    }
    const id = target.identity ? validateIdentityDescriptor(target.identity) : undefined;
    if (id && id.flashSizeEncoding === 'none') {
        throw new Error('Target has no internal flash (encoding=none) and cannot be backed up.');
    }
    const isDynamic = hasMemoryMap(target) || target.mode === 'memory-map' || Boolean(id);

    if (isDynamic && !target.uid) {
        if (id) {
            throw new Error('Target with STM32 identity descriptor requires a valid factory UID for a managed backup.');
        }
        if (!Number.isSafeInteger(target.cpuid) || target.cpuid < 0 || target.cpuid > 0xffffffff ||
            !Number.isSafeInteger(target.flashStart) || target.flashStart < 0 ||
            !Number.isSafeInteger(target.flashBytes) || target.flashBytes < 1024 || target.flashBytes > MAX_BACKUP_BYTES ||
            typeof target.driver !== 'string' || !target.driver.trim()) {
            throw new Error('Invalid generic backup target identity.');
        }
        const flashRegions = normalizeRegions(target.flashRegions, 'flash');
        const ramRegions = normalizeRegions(target.ramRegions, 'RAM');
        return {
            mode: 'memory-map',
            driver: target.driver.trim(),
            ...(typeof target.family === 'string' && target.family.trim() ? { family: target.family.trim() } : {}),
            cpuid: target.cpuid,
            flashStart: target.flashStart,
            flashBytes: target.flashBytes,
            flashKiB: target.flashKiB ?? Math.round(target.flashBytes / 1024),
            ...(flashRegions ? { flashRegions } : {}),
            ...(ramRegions ? { ramRegions } : {})
        };
    }

    if (![target.cpuid, target.deviceId].every(Number.isSafeInteger) ||
        target.cpuid < 0 || target.cpuid > 0xffffffff || target.deviceId < 0 || target.deviceId > 0xffffffff) {
        throw new Error('Invalid backup target identity.');
    }

    const flashStart = target.flashStart ?? id?.flashStart ?? FLASH_BASE;
    const flashBytes = target.flashBytes ?? (Number.isSafeInteger(target.flashKiB) ? target.flashKiB * 1024 : undefined);
    const flashKiB = target.flashKiB ?? (Number.isSafeInteger(flashBytes) ? Math.round(flashBytes / 1024) : undefined);
    if (!Number.isSafeInteger(flashStart) || flashStart < 0 || flashStart > 0xffffffff ||
        !Number.isSafeInteger(flashBytes) || flashBytes < 1024 || flashBytes > MAX_BACKUP_BYTES ||
        !Number.isSafeInteger(flashKiB) || flashKiB * 1024 !== flashBytes) {
        throw new Error('Invalid backup target flash geometry.');
    }
    if (id && id.flashStart !== flashStart) {
        throw new Error(`Target flashStart (0x${flashStart.toString(16)}) does not match identity.flash_start (0x${id.flashStart.toString(16)}).`);
    }

    validateStm32Target({ ...target, flashStart, flashBytes, flashKiB });

    const uidFormat = target.uidFormat ?? (id ? uidFormatForWords(id.uidWords) : UID_FORMAT_96);
    if (uidFormat !== UID_FORMAT_96 && uidFormat !== UID_FORMAT_64) {
        throw new Error(`Unsupported backup UID format '${uidFormat}'.`);
    }
    if (id && uidFormat !== uidFormatForWords(id.uidWords)) {
        throw new Error(`Backup UID format '${uidFormat}' does not match identity.uid_words (${id.uidWords}).`);
    }
    if (!isValidUid(target.uid, uidFormat)) {
        throw new Error(`A valid STM32 factory UID (${uidFormat}) is required for a managed backup.`);
    }

    const flashRegions = normalizeRegions(target.flashRegions, 'flash');
    const ramRegions = normalizeRegions(target.ramRegions, 'RAM');
    const driver = typeof target.driver === 'string' && target.driver.trim() ? target.driver.trim() : undefined;
    const family = typeof target.family === 'string' && target.family.trim() ? target.family.trim() : undefined;

    return {
        ...(isDynamic ? { mode: 'memory-map' } : {}),
        ...(driver ? { driver } : {}),
        ...(family ? { family } : {}),
        cpuid: target.cpuid,
        deviceId: target.deviceId,
        flashStart,
        flashBytes,
        flashKiB,
        uid: target.uid,
        uidFormat,
        ...(flashRegions ? { flashRegions } : {}),
        ...(ramRegions ? { ramRegions } : {}),
        ...(id ? { identity: serializeIdentityDescriptor(id) } : {})
    };
}

// If either side has a UID, a match on driver and flash size alone is unsafe.
function assertSameTarget(expected, actual) {
    const a = identity(expected);
    const b = identity(actual);
    if (a.uid || b.uid) {
        if (!a.uid || !b.uid || a.uidFormat !== b.uidFormat || a.uid !== b.uid ||
            a.cpuid !== b.cpuid || a.deviceId !== b.deviceId ||
            a.flashKiB !== b.flashKiB || a.flashStart !== b.flashStart || a.flashBytes !== b.flashBytes) {
            throw new Error('Backup belongs to a different STM32. UID, UID format, device identity, and flash geometry must match.');
        }
        if (a.identity && b.identity) {
            const idA = validateIdentityDescriptor(a.identity);
            const idB = validateIdentityDescriptor(b.identity);
            if (idA.deviceAddr !== idB.deviceAddr || idA.uidAddr !== idB.uidAddr ||
                idA.flashSizeAddr !== idB.flashSizeAddr || idA.flashSizeWidth !== idB.flashSizeWidth ||
                idA.uidWords !== idB.uidWords || idA.flashStart !== idB.flashStart ||
                idA.flashSizeEncoding !== idB.flashSizeEncoding) {
                throw new Error('Backup identity descriptor does not match the live target hardware.');
            }
        }
        return;
    }
    if (a.driver !== b.driver || a.cpuid !== b.cpuid || a.flashStart !== b.flashStart || a.flashBytes !== b.flashBytes) {
        throw new Error('Backup belongs to a different target MCU. Driver, CPUID and flash geometry must match.');
    }
}

function migrateManifestTarget(manifest) {
    if (!manifest || !SUPPORTED_FORMATS.has(manifest.format) || !SUPPORTED_VERSIONS.has(manifest.version)) {
        throw new Error('Unsupported or incomplete MAGIC backup manifest. Select backup.json from a managed backup.');
    }
    const rawTarget = manifest.target;
    if (!rawTarget || typeof rawTarget !== 'object') {
        throw new Error('Backup manifest is missing target identity.');
    }

    if (manifest.version === 1) {
        // Older manifests store the flash range outside the target descriptor.
        const uidFormat = rawTarget.uidFormat ?? manifest.uidFormat ?? (rawTarget.uid ? UID_FORMAT_96 : undefined);
        const migrated = {
            ...rawTarget,
            ...(uidFormat ? { uidFormat } : {}),
            flashStart: rawTarget.flashStart ?? manifest.address,
            flashBytes: rawTarget.flashBytes ?? manifest.length,
            flashKiB: rawTarget.flashKiB ?? Math.round(manifest.length / 1024),
            ...(manifest.targetName && !rawTarget.driver ? { driver: manifest.targetName } : {}),
            ...(manifest.targetFamily && !rawTarget.family ? { family: manifest.targetFamily } : {})
        };
        const chip = identity(migrated);
        return {
            ...chip,
            ...(chip.identity ? { identity: validateIdentityDescriptor(chip.identity) } : {})
        };
    }

    // Reject conflicting geometry before using the manifest to address flash.
    if (rawTarget.flashStart !== manifest.address || rawTarget.flashBytes !== manifest.length) {
        throw new Error('Backup manifest v2 address/length does not match target flash geometry.');
    }
    if (rawTarget.uid && manifest.uidFormat !== rawTarget.uidFormat) {
        throw new Error('Backup manifest v2 uidFormat mismatch.');
    }
    const chip = identity(rawTarget);
    return {
        ...chip,
        ...(chip.identity ? { identity: validateIdentityDescriptor(chip.identity) } : {})
    };
}

function createManifest(bytes, target, reason) {
    const profile = validateStm32Target(target);
    const chip = identity(target);
    const flashStart = chip.flashStart;
    const expectedLength = chip.flashBytes;
    if (!Buffer.isBuffer(bytes) || bytes.length !== expectedLength) {
        throw new Error('Target backup size is incorrect.');
    }
    return {
        format: chip.uid ? FORMAT : GENERIC_FORMAT,
        version: MANIFEST_VERSION,
        createdAt: new Date().toISOString(),
        reason,
        targetName: profile.name,
        targetFamily: profile.family,
        ...(chip.uid ? { uidFormat: chip.uidFormat } : {}),
        address: flashStart,
        length: bytes.length,
        sha256: sha256(bytes),
        target: chip
    };
}

function validateBackup(manifest, bytes) {
    if (!manifest || !SUPPORTED_FORMATS.has(manifest.format) || !SUPPORTED_VERSIONS.has(manifest.version) ||
        !Number.isSafeInteger(manifest.address) || manifest.address < 0 || manifest.address > 0xffffffff ||
        !Number.isSafeInteger(manifest.length) || manifest.length < 1024 || manifest.length > MAX_BACKUP_BYTES ||
        manifest.address + manifest.length > 0x100000000 ||
        typeof manifest.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(manifest.sha256) ||
        typeof manifest.createdAt !== 'string' || !Number.isFinite(Date.parse(manifest.createdAt))) {
        throw new Error('Unsupported or incomplete MAGIC backup manifest. Select backup.json from a managed backup.');
    }
    const normalizedTarget = migrateManifestTarget(manifest);
    const expectedLength = normalizedTarget.flashBytes;
    if (manifest.length !== expectedLength || !Buffer.isBuffer(bytes) || bytes.length !== manifest.length) {
        throw new Error('Backup length does not match its manifest and target flash size.');
    }
    if (sha256(bytes) !== manifest.sha256) { throw new Error('Backup checksum mismatch. Restore aborted.'); }
    return manifest;
}

/**
 * @brief Publish the manifest only after the flash dump has been flushed.
 * @param directory Backup folder containing backup.bin.
 * @param bytes Contents of the completed dump.
 * @param target Device metadata captured for this backup.
 * @param reason Operation that requested the backup.
 * @returns A promise for the manifest and its path. Rejects on validation or file errors.
 * @pre GDB has finished writing the binary.
 * @note The caller must wait for success before programming the device.
 */
async function saveManifest(directory, bytes, target, reason) {
    const manifest = createManifest(bytes, target, reason);
    const file = path.join(directory, 'backup.json');
    const temporary = path.join(directory, 'backup.json.tmp');
    // Windows FlushFileBuffers requires write access, even though no bytes change.
    const raw = await fs.open(path.join(directory, 'backup.bin'), 'r+');
    try { await raw.sync(); } finally { await raw.close(); }
    const handle = await fs.open(temporary, 'wx', 0o600);
    try {
        await handle.writeFile(JSON.stringify(manifest, null, 4) + '\n');
        await handle.sync();
    } finally { await handle.close(); }
    await fs.rename(temporary, file);
    return { manifest, manifestPath: file };
}

// Bound the file size before allocating memory for an imported backup.
async function readBackup(manifestPath) {
    if (path.basename(manifestPath) !== 'backup.json') {
        throw new Error('Select backup.json. Legacy raw BIN backups have no recorded chip UID/checksum and cannot be restored automatically.');
    }
    if ((await fs.stat(manifestPath)).size > 32768) { throw new Error('Backup manifest is too large.'); }
    let manifest;
    try { manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')); }
    catch { throw new Error('Backup manifest is not valid JSON.'); }
    const backupPath = path.join(path.dirname(manifestPath), 'backup.bin');
    const rawSize = (await fs.stat(backupPath)).size;
    if (rawSize < 4096 || rawSize > MAX_BACKUP_BYTES || rawSize % 1024 !== 0) {
        throw new Error('Invalid full-bank backup length.');
    }
    const bytes = await fs.readFile(backupPath);
    validateBackup(manifest, bytes);
    const target = migrateManifestTarget(manifest);
    return { manifestPath, backupPath, manifest, target, bytes };
}

// Wrap the full bank in an ELF so GDB uses the flash driver at the original base.
// An erased bank is a valid restore point even without a reset vector.
function backupImage(bytes, target) {
    const chip = identity(target);
    const flashStart = chip.flashStart;
    const expectedLength = chip.flashBytes;
    if (!Buffer.isBuffer(bytes) || bytes.length !== expectedLength) { throw new Error('Invalid full-bank backup length.'); }
    const resetVector = bytes.readUInt32LE(4);
    const resetAddress = resetVector - (resetVector % 2);
    const validResetVector = Boolean(resetVector & 1) && resetAddress >= flashStart && resetAddress < flashStart + bytes.length;
    const buffer = Buffer.alloc(256 + bytes.length);
    buffer.writeUInt32BE(0x7f454c46, 0);
    buffer[4] = 1; buffer[5] = 1; buffer[6] = 1;
    buffer.writeUInt16LE(2, 16); buffer.writeUInt16LE(40, 18); buffer.writeUInt32LE(1, 20);
    buffer.writeUInt32LE(validResetVector ? resetVector : flashStart, 24);
    buffer.writeUInt32LE(52, 28); buffer.writeUInt32LE(84, 32); buffer.writeUInt32LE(0x05000200, 36);
    buffer.writeUInt16LE(52, 40); buffer.writeUInt16LE(32, 42); buffer.writeUInt16LE(1, 44);
    buffer.writeUInt16LE(40, 46); buffer.writeUInt16LE(3, 48); buffer.writeUInt16LE(2, 50);
    buffer.writeUInt32LE(1, 52); buffer.writeUInt32LE(256, 56);
    buffer.writeUInt32LE(flashStart, 60); buffer.writeUInt32LE(flashStart, 64);
    buffer.writeUInt32LE(bytes.length, 68); buffer.writeUInt32LE(bytes.length, 72);
    buffer.writeUInt32LE(5, 76); buffer.writeUInt32LE(4, 80);
    // GDB needs a loadable section as well as the program header.
    buffer.writeUInt32LE(1, 124); buffer.writeUInt32LE(1, 128); buffer.writeUInt32LE(6, 132);
    buffer.writeUInt32LE(flashStart, 136); buffer.writeUInt32LE(256, 140); buffer.writeUInt32LE(bytes.length, 144);
    buffer.writeUInt32LE(4, 156);
    const names = Buffer.from('\0.flash\0.shstrtab\0');
    buffer.writeUInt32LE(8, 164); buffer.writeUInt32LE(3, 168);
    buffer.writeUInt32LE(204, 180); buffer.writeUInt32LE(names.length, 184); buffer.writeUInt32LE(1, 196);
    names.copy(buffer, 204);
    bytes.copy(buffer, 256);
    const image = parseElf(buffer, { flashBase: flashStart, flashEnd: flashStart + bytes.length, allowNonBootable: true });
    const profile = validateTargetImage(image, { ...target, ...chip, ...(target.identity ? { identity: validateIdentityDescriptor(target.identity) } : {}) }, { allowNonBootable: true });
    const bootable = Boolean(image.bootable && isValidStackPointer(image.stack, profile));
    const blank = bytes.every(byte => byte === 0xff);
    return {
        ...image,
        bootable,
        blank,
        resetAddress: bootable ? image.resetAddress : undefined
    };
}

module.exports = {
    MANIFEST_VERSION,
    SUPPORTED_VERSIONS,
    identity,
    assertSameTarget,
    migrateManifestTarget,
    createManifest,
    validateBackup,
    saveManifest,
    readBackup,
    backupImage
};
