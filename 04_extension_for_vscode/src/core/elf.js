/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file elf.js @brief Validate ARM ELF32 images against target memory and verify flash readback. */
const crypto = require('node:crypto');
const { resolveTargetProfile, isValidStackPointer } = require('./targets');
const FLASH_BASE = 0x08000000;

// Before inspection the ELF can only suggest a base. Check it against the live map later.
function detectElfFlashBase(buffer, { flashOffset = 0 } = {}) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 52 || buffer.readUInt32BE(0) !== 0x7f454c46) {
        return FLASH_BASE;
    }
    const offset = buffer.readUInt32LE(28);
    const entrySize = buffer.readUInt16LE(42);
    const count = buffer.readUInt16LE(44);
    if (count < 1 || count > 128 || entrySize < 32 || offset < 52 || offset + count * entrySize > buffer.length) {
        return FLASH_BASE;
    }
    let lowest;
    for (let i = 0; i < count; i++) {
        const hdr = offset + i * entrySize;
        if (buffer.readUInt32LE(hdr) !== 1) { continue; }
        const size = buffer.readUInt32LE(hdr + 16);
        const paddr = buffer.readUInt32LE(hdr + 12);
        if (size > 0 && (lowest === undefined || paddr < lowest)) { lowest = paddr; }
    }
    if (lowest === undefined) { return FLASH_BASE; }
    const base = lowest - flashOffset;
    return base >= 0 && base % 0x400 === 0 ? base : FLASH_BASE;
}

/**
 * @brief Validate the image before generating a GDB load command.
 * @param buffer Raw ELF file bytes.
 * @param options Flash bounds and application offset in bytes.
 * @returns Loadable sections, boot information and the image hash.
 * @throws If the image is malformed or outside the supplied bounds.
 * @note Only a full-bank restore may opt into allowNonBootable.
 */
function parseElf(buffer, { flashBase = FLASH_BASE, flashOffset = 0, flashEnd, allowNonBootable = false } = {}) {
    if (!Number.isSafeInteger(flashBase) || flashBase < 0 || flashBase > 0xffffffff) {
        throw new Error('Invalid flash base address.');
    }
    if (!Number.isSafeInteger(flashOffset) || flashOffset < 0 || flashOffset > 0x200000 || flashOffset % 0x400 !== 0) {
        throw new Error('Flash offset must be 0 or a 1 KiB-aligned offset (multiple of 0x400).');
    }
    const expectedBase = flashBase + flashOffset;
    const maxFlashEnd = flashEnd ?? (flashBase + 0x00200000);
    if (!Buffer.isBuffer(buffer) || buffer.length < 52 || buffer.readUInt32BE(0) !== 0x7f454c46) {
        throw new Error('Not an ELF file. Choose the STM32 ELF, not a BIN or an ESP32 image.');
    }
    if (buffer[4] !== 1 || buffer[5] !== 1 || buffer[6] !== 1 ||
        buffer.readUInt16LE(16) !== 2 || buffer.readUInt16LE(18) !== 40) {
        throw new Error('Expected a little-endian ARM ELF32 executable (STM32).');
    }
    const offset = buffer.readUInt32LE(28);
    const entrySize = buffer.readUInt16LE(42);
    const count = buffer.readUInt16LE(44);
    if (count < 1 || count > 128 || entrySize < 32 || offset < 52 ||
        offset + count * entrySize > buffer.length) {
        throw new Error('Invalid ELF program header table.');
    }
    const loads = [];
    for (let index = 0; index < count; index++) {
        const header = offset + index * entrySize;
        if (buffer.readUInt32LE(header) !== 1) { continue; }
        const fileOffset = buffer.readUInt32LE(header + 4);
        const virtualAddress = buffer.readUInt32LE(header + 8);
        const address = buffer.readUInt32LE(header + 12);
        const size = buffer.readUInt32LE(header + 16);
        const memorySize = buffer.readUInt32LE(header + 20);
        if (fileOffset + size > buffer.length || size > memorySize || address + memorySize > 0x100000000 ||
            virtualAddress + memorySize > 0x100000000) {
            throw new Error('Invalid ELF loadable segment bounds.');
        }
        if (size > 0) {
            if (address < flashBase || address + size > maxFlashEnd) {
                throw new Error(`This version supports flash-based images starting at 0x${flashBase.toString(16).padStart(8, '0')}.`);
            }
            loads.push({ address, virtualAddress, size, fileOffset });
        }
    }
    // GDB loads sections, not all PT_LOAD padding. Bound every allocated file section to
    // its matching segment/LMA, so the validated bytes are exactly the bytes GDB can load.
    const sectionOffset = buffer.readUInt32LE(32);
    const sectionSize = buffer.readUInt16LE(46);
    const sectionCount = buffer.readUInt16LE(48);
    if (sectionCount < 1 || sectionCount > 8192 || sectionSize < 40 || sectionOffset < 52 ||
        sectionOffset + sectionCount * sectionSize > buffer.length) {
        throw new Error('A valid ELF section header table is required for GDB load.');
    }
    // Startup code clears BSS in RAM, so it contributes no file bytes to flash.
    const segments = [];
    for (let index = 0; index < sectionCount; index++) {
        const header = sectionOffset + index * sectionSize;
        const type = buffer.readUInt32LE(header + 4);
        const flags = buffer.readUInt32LE(header + 8);
        const virtualAddress = buffer.readUInt32LE(header + 12);
        const fileOffset = buffer.readUInt32LE(header + 16);
        const size = buffer.readUInt32LE(header + 20);
        if (!(flags & 2) || type === 8 || size === 0) { continue; } // Non-allocated or BSS.
        if (type === 0 || (flags & 0x800) || fileOffset + size > buffer.length ||
            virtualAddress + size > 0x100000000) {
            throw new Error('Invalid allocated ELF section bounds or compression.');
        }
        const matches = loads.filter(load => fileOffset >= load.fileOffset &&
            fileOffset + size <= load.fileOffset + load.size &&
            virtualAddress === load.virtualAddress + fileOffset - load.fileOffset);
        if (matches.length !== 1) {
            throw new Error('Every loadable ELF section must map to one validated flash segment.');
        }
        const load = matches[0];
        segments.push({ address: load.address + fileOffset - load.fileOffset, size, fileOffset });
    }
    segments.sort((a, b) => a.address - b.address);
    if (!segments.length || segments[0].address !== expectedBase || segments[0].size < 8) {
        throw new Error(flashOffset === 0 && flashBase === FLASH_BASE
            ? 'A standalone image with a vector table at 0x08000000 is required.'
            : `An application image with a vector table at 0x${expectedBase.toString(16).padStart(8, '0')} is required.`);
    }
    for (let index = 1; index < segments.length; index++) {
        if (segments[index].address < segments[index - 1].address + segments[index - 1].size) {
            throw new Error('Overlapping ELF flash segments are not supported.');
        }
    }
    // Cortex-M stores the initial stack pointer first. The reset vector must select Thumb.
    const vector = segments[0].fileOffset;
    const stack = buffer.readUInt32LE(vector);
    const resetVector = buffer.readUInt32LE(vector + 4);
    const resetAddress = resetVector - (resetVector % 2);
    const validResetVector = Boolean(resetVector & 1) &&
        segments.some(s => resetAddress >= s.address && resetAddress < s.address + s.size);
    if (!validResetVector && !allowNonBootable) {
        throw new Error('The reset vector must point to Thumb code inside the image.');
    }
    return {
        buffer, segments, flashOffset, stack,
        bootable: validResetVector,
        resetAddress: validResetVector ? resetAddress : undefined,
        start: expectedBase,
        end: Math.max(...segments.map(s => s.address + s.size)),
        loadBytes: segments.reduce((sum, s) => sum + s.size, 0),
        sha256: crypto.createHash('sha256').update(buffer).digest('hex')
    };
}

function validateStm32Target(target) {
    return resolveTargetProfile(target);
}

// Even a valid ELF can start inside a sector shared with the bootloader.
function validateStm32Image(image, target, { allowNonBootable = false } = {}) {
    const profile = validateStm32Target(target);
    const flashStart = profile.flashStart ?? FLASH_BASE;
    const flashBytes = profile.flashBytes ?? target.flashKiB * 1024;
    if (!Number.isSafeInteger(flashBytes) || flashBytes <= 0) {
        throw new Error(`${profile.name} has no writable internal flash.`);
    }
    if (image.start < flashStart || image.end > flashStart + flashBytes) {
        throw new Error(`ELF exceeds the ${profile.name}'s reported ${Math.round(flashBytes / 1024)} KiB flash.`);
    }
    if (image.start > flashStart) {
        const region = target.eraseRegions?.find(r => image.start >= r.start && image.start < r.end);
        // Erasing the first application sector must leave the bootloader intact.
        if (!region || !Number.isSafeInteger(region.blockSize) || region.blockSize <= 0) {
            throw new Error('Bootloader offset requires erase blocksize from the live probe memory map.');
        }
        if ((image.start - region.start) % region.blockSize) {
            throw new Error(`Offset 0x${(image.start - flashStart).toString(16)} shares an erase block with the bootloader. Align the application to a ${region.blockSize}-byte sector in this region.`);
        }
    }
    const validStack = isValidStackPointer(image.stack, profile);
    if (!validStack && !allowNonBootable) {
        throw new Error(`Initial stack must be 8-byte aligned inside ${profile.name} SRAM.`);
    }
    return profile;
}

// Keep the target-neutral name available to callers using dynamic memory maps.
const validateTargetImage = validateStm32Image;
const validateF103Target = validateStm32Target;
const validateF103Image = validateStm32Image;

// Only compare bytes GDB loaded. Gaps between sections may contain unrelated data.
function verifyReadback(image, readback) {
    if (readback.length !== image.end - image.start) { throw new Error('Flash readback length is incorrect.'); }
    for (const segment of image.segments) {
        const expected = image.buffer.subarray(segment.fileOffset, segment.fileOffset + segment.size);
        const actual = readback.subarray(segment.address - image.start, segment.address - image.start + segment.size);
        if (!expected.equals(actual)) { throw new Error(`Flash readback mismatch at 0x${segment.address.toString(16)}.`); }
    }
}

module.exports = {
    detectElfFlashBase,
    parseElf,
    validateStm32Target,
    validateStm32Image,
    validateTargetImage,
    validateF103Target,
    validateF103Image,
    verifyReadback,
    FLASH_BASE
};
