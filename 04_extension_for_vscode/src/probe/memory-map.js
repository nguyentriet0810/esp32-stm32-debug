/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file memory-map.js @brief Parse and strictly validate GDB RSP qXfer:memory-map:read XML returned by Black Magic Debug. */

function unescapeRsp(text) {
    let out = '';
    for (let i = 0; i < text.length; i++) {
        if (text[i] === '}' && i + 1 < text.length) {
            out += String.fromCharCode(text.charCodeAt(++i) ^ 0x20);
        } else {
            out += text[i];
        }
    }
    return out;
}

function parseHexOrDec(value) {
    const text = String(value ?? '').trim();
    if (/^0x[0-9a-fA-F]+$/.test(text)) { return Number.parseInt(text.slice(2), 16); }
    if (/^\d+$/.test(text)) { return Number.parseInt(text, 10); }
    return NaN;
}

// Merge adjacent ranges for bounds checks while keeping erase sizes per region.
function coalesceRegions(regions, label = 'memory') {
    const sorted = [...regions].sort((a, b) => a.start - b.start || a.end - b.end);
    const merged = [];
    for (const region of sorted) {
        const last = merged.at(-1);
        if (last) {
            if (region.start < last.end) {
                throw new Error(`Probe memory-map XML has overlapping ${label} regions at 0x${region.start.toString(16)}.`);
            }
            if (region.start === last.end) {
                last.end = region.end;
                last.length = last.end - last.start;
                continue;
            }
        }
        merged.push({ start: region.start, end: region.end, length: region.length });
    }
    return merged;
}

function assertNoCrossOverlap(flashRegions, ramRegions) {
    for (const flash of flashRegions) {
        for (const ram of ramRegions) {
            if (flash.start < ram.end && ram.start < flash.end) {
                throw new Error(`Probe memory-map XML has overlapping flash and RAM regions near 0x${flash.start.toString(16)}.`);
            }
        }
    }
}

// Some devices place internal flash at a nonstandard base.
function selectPrimaryFlashRegion(flashRegions, preferredFlashStart) {
    if (!Array.isArray(flashRegions) || !flashRegions.length) { return undefined; }
    if (preferredFlashStart !== undefined && preferredFlashStart !== null) {
        return flashRegions.find(r => r.start === preferredFlashStart);
    }
    return flashRegions.find(r => r.start === 0x08000000) ?? flashRegions[0];
}

// A RAM-only target can still expose its identity even when it cannot be programmed.
function parseMemoryMapXml(xml, { allowEmptyFlash = false, preferredFlashStart } = {}) {
    if (typeof xml !== 'string' || !xml.includes('<memory-map')) {
        throw new Error('Probe did not return a valid GDB <memory-map> XML document.');
    }
    const flashRaw = [];
    const ramRaw = [];
    if (!/<\/memory-map\s*>/i.test(xml)) { throw new Error('Truncated probe memory-map XML.'); }
    // Keep erase geometry separate. Contiguous banks can contain different sector sizes.
    const eraseRegions = [];
    const tagRegex = /<memory\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/memory\s*>)/gi;
    let match;
    while ((match = tagRegex.exec(xml)) !== null) {
        const attrs = match[1];
        const type = /\btype\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1]?.toLowerCase();
        if (type !== 'flash' && type !== 'ram') { continue; }
        const start = parseHexOrDec(/\bstart\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1]);
        const length = parseHexOrDec(/\blength\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1]);
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(length) || start < 0 || length <= 0 || start + length > 0x100000000) {
            throw new Error(`Probe memory-map XML contains invalid or wrapping ${type} region bounds.`);
        }
        const entry = { start, end: start + length, length };
        if (type === 'flash') {
            flashRaw.push(entry);
            const block = /<property\s+name\s*=\s*["']blocksize["']\s*>([^<]*)<\/property\s*>/i.exec(match[2] ?? '');
            if (block) {
                const blockSize = parseHexOrDec(block[1]);
                if (!Number.isSafeInteger(blockSize) || blockSize <= 0 || (blockSize & (blockSize - 1)) ||
                    start % blockSize || length % blockSize) {
                    throw new Error('Invalid flash erase blocksize in probe memory-map XML.');
                }
                eraseRegions.push({ ...entry, blockSize });
            }
        }
        else { ramRaw.push(entry); }
    }
    const flashRegions = coalesceRegions(flashRaw, 'flash');
    const ramRegions = coalesceRegions(ramRaw, 'RAM');
    assertNoCrossOverlap(flashRegions, ramRegions);

    if (!flashRegions.length) {
        if (allowEmptyFlash) {
            return { flashRegions: [], ramRegions, flashStart: 0, flashBytes: 0, flashKiB: 0 };
        }
        throw new Error('Probe memory-map XML contains no flash regions.');
    }

    const primary = selectPrimaryFlashRegion(flashRegions, preferredFlashStart);
    if (!primary) {
        throw new Error(`Probe memory-map XML has no flash region starting at 0x${preferredFlashStart.toString(16)}.`);
    }
    return {
        flashRegions,
        eraseRegions,
        ramRegions,
        flashStart: primary.start,
        flashBytes: primary.length,
        flashKiB: Math.round(primary.length / 1024)
    };
}

module.exports = { unescapeRsp, coalesceRegions, selectPrimaryFlashRegion, parseMemoryMapXml };
