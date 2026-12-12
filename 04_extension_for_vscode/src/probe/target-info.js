/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file target-info.js @brief Validate firmware identity metadata and plan register checks before flash access. */

const CPUID_ADDR = 0xe000ed00;
const UID_FORMAT_96 = 'stm32-u32-words-hex';
const UID_FORMAT_64 = 'stm32-u32-words64-hex';
const UID_FORMAT = UID_FORMAT_96; // Legacy callers use this name for UID96.
const SUPPORTED_UID_FORMATS = new Map([
    [UID_FORMAT_96, { words: 3, hexLength: 24 }],
    [UID_FORMAT_64, { words: 2, hexLength: 16 }]
]);

const MAGIC_INFO_PREFIX = 'MAGIC_INFO_V1 ';
const MAX_MAGIC_INFO_LINE_BYTES = 1024;
const IDENTITY_SCHEMA = 1;
const IDENTITY_CAP = 'identity-metadata';
const IDENTITY_REQUIRED_ERROR = 'identity_metadata_client_required';
const VALID_UID_STATUS = new Set(['ok', 'unsupported', 'read_error']);
const FLASH_SIZE_ENCODINGS = new Set(['kib', 'low-byte-kib', 'l1-category4', 'words-minus-one', 'fixed-64k', 'none']);
const H7RS_DEV_ID = 0x485;
const WB0_PROTECTION_MASK = 0x180000;

function parseUint32(value) {
    if (typeof value === 'number') {
        return Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff ? value : undefined;
    }
    if (typeof value === 'string') {
        const text = value.trim();
        if (/^0x[0-9a-fA-F]{1,8}$/.test(text)) { return Number.parseInt(text.slice(2), 16); }
        if (/^\d+$/.test(text)) {
            const parsed = Number.parseInt(text, 10);
            return parsed >= 0 && parsed <= 0xffffffff ? parsed : undefined;
        }
    }
    return undefined;
}

function formatHex32(value) {
    return `0x${(value >>> 0).toString(16).padStart(8, '0')}`;
}

function uidFormatForWords(words) {
    if (words === 2) { return UID_FORMAT_64; }
    if (words === 3) { return UID_FORMAT_96; }
    return undefined;
}

function uidSpec(uidFormat) {
    return SUPPORTED_UID_FORMATS.get(uidFormat);
}

function isValidUid(uid, uidFormat = UID_FORMAT_96) {
    const spec = uidSpec(uidFormat);
    if (!spec || typeof uid !== 'string' || uid.length !== spec.hexLength) { return false; }
    if (!/^[0-9a-f]+$/.test(uid)) { return false; }
    if (/^(0+|f+)$/.test(uid)) { return false; }
    return true;
}

// Preserve register order when formatting little-endian words. Never pad a UID64.
function formatUidWords(buffer, words = 3) {
    if ((words !== 2 && words !== 3) || !Buffer.isBuffer(buffer) || buffer.length !== words * 4) {
        return undefined;
    }
    const parts = [];
    for (let word = 0; word < words; word++) {
        parts.push(buffer.readUInt32LE(word * 4).toString(16).padStart(8, '0'));
    }
    const uid = parts.join('');
    return isValidUid(uid, uidFormatForWords(words)) ? uid : undefined;
}

// Validate addresses and widths before using firmware data to generate GDB reads.
function validateIdentityDescriptor(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('MAGIC_INFO_V1 target.identity must be an object.');
    }
    if (raw.schema !== IDENTITY_SCHEMA) {
        throw new Error(`Unsupported target.identity schema: ${raw.schema}. Expected schema ${IDENTITY_SCHEMA}.`);
    }

    const deviceAddr = parseUint32(raw.device_addr ?? raw.deviceAddr);
    if (deviceAddr === undefined || deviceAddr % 4 !== 0 || deviceAddr + 4 > 0x100000000) {
        throw new Error('target.identity has an invalid or unaligned device_addr.');
    }

    const uidWords = raw.uid_words ?? raw.uidWords;
    if (uidWords !== 2 && uidWords !== 3) {
        throw new Error(`target.identity has invalid uid_words (${uidWords}); expected 2 or 3.`);
    }

    const uidAddr = parseUint32(raw.uid_addr ?? raw.uidAddr);
    if (uidAddr === undefined || uidAddr % 4 !== 0 || uidAddr + uidWords * 4 > 0x100000000) {
        throw new Error('target.identity has an invalid, unaligned, or wrapping uid_addr.');
    }

    const flashStart = parseUint32(raw.flash_start ?? raw.flashStart);
    if (flashStart === undefined || flashStart % 4 !== 0) {
        throw new Error('target.identity has an invalid or unaligned flash_start.');
    }

    const encoding = raw.flash_size_encoding ?? raw.flashSizeEncoding;
    if (typeof encoding !== 'string' || !FLASH_SIZE_ENCODINGS.has(encoding)) {
        throw new Error(`Unsupported target.identity flash_size_encoding: ${encoding}.`);
    }

    const rawSizeWidth = raw.flash_size_width ?? raw.flashSizeWidth;
    const rawSizeAddr = Object.prototype.hasOwnProperty.call(raw, 'flash_size_addr')
        ? raw.flash_size_addr
        : raw.flashSizeAddr;

    let flashSizeWidth;
    let flashSizeAddr;
    if (encoding === 'fixed-64k' || encoding === 'none') {
        if (rawSizeWidth !== 0) {
            throw new Error(`target.identity encoding '${encoding}' requires flash_size_width=0 (got ${rawSizeWidth}).`);
        }
        if (rawSizeAddr !== null) {
            throw new Error(`target.identity encoding '${encoding}' requires flash_size_addr=null.`);
        }
        flashSizeWidth = 0;
        flashSizeAddr = null;
    } else if (encoding === 'words-minus-one') {
        if (rawSizeWidth !== 4) {
            throw new Error(`target.identity encoding 'words-minus-one' requires flash_size_width=4 (got ${rawSizeWidth}).`);
        }
        flashSizeAddr = parseUint32(rawSizeAddr);
        if (flashSizeAddr === undefined || flashSizeAddr % 4 !== 0 || flashSizeAddr + 4 > 0x100000000) {
            throw new Error('target.identity has an invalid or unaligned 32-bit flash_size_addr.');
        }
        flashSizeWidth = 4;
    } else {
        // 'kib', 'low-byte-kib', 'l1-category4'
        if (rawSizeWidth !== 2) {
            throw new Error(`target.identity encoding '${encoding}' requires flash_size_width=2 (got ${rawSizeWidth}).`);
        }
        flashSizeAddr = parseUint32(rawSizeAddr);
        if (flashSizeAddr === undefined || flashSizeAddr % 2 !== 0 || flashSizeAddr + 2 > 0x100000000) {
            throw new Error('target.identity has an invalid or unaligned 16-bit flash_size_addr.');
        }
        flashSizeWidth = 2;
    }

    return {
        schema: IDENTITY_SCHEMA,
        deviceAddr,
        flashSizeAddr,
        flashSizeWidth,
        flashSizeEncoding: encoding,
        uidAddr,
        uidWords,
        flashStart
    };
}

function serializeIdentityDescriptor(raw) {
    const id = validateIdentityDescriptor(raw);
    return {
        schema: id.schema,
        device_addr: formatHex32(id.deviceAddr),
        flash_size_addr: id.flashSizeAddr === null ? null : formatHex32(id.flashSizeAddr),
        flash_size_width: id.flashSizeWidth,
        flash_size_encoding: id.flashSizeEncoding,
        uid_addr: formatHex32(id.uidAddr),
        uid_words: id.uidWords,
        flash_start: formatHex32(id.flashStart)
    };
}

// Raw size values have different meanings on different STM32 families.
function decodeFlashSignature(rawValue, encoding, { deviceId } = {}) {
    if (!FLASH_SIZE_ENCODINGS.has(encoding)) {
        throw new Error(`Unsupported flash signature encoding: ${encoding}.`);
    }
    if (encoding === 'none') {
        throw new Error('Target has no internal flash (encoding=none).');
    }
    if (encoding === 'fixed-64k') {
        if (!Number.isSafeInteger(deviceId) || (deviceId & 0xfff) !== H7RS_DEV_ID) {
            throw new Error(`fixed-64k target requires verified DEV_ID 0x${H7RS_DEV_ID.toString(16)}.`);
        }
        return { flashKiB: 64, protectionOk: true };
    }
    if (!Number.isSafeInteger(rawValue) || rawValue < 0 || rawValue > 0xffffffff) {
        throw new Error(`Invalid raw flash signature register value (${rawValue}).`);
    }
    if (encoding === 'kib') {
        const raw = rawValue & 0xffff;
        if (raw < 8 || raw > 4096 || raw === 0xffff) {
            throw new Error(`Invalid target flash size signature (${raw}).`);
        }
        return { flashKiB: raw, protectionOk: true };
    }
    if (encoding === 'low-byte-kib') {
        const kib = rawValue & 0xff;
        if (kib < 8 || kib > 255) {
            throw new Error(`Invalid low-byte flash size signature (${kib}).`);
        }
        return { flashKiB: kib, protectionOk: true };
    }
    if (encoding === 'l1-category4') {
        const raw = rawValue & 0xffff;
        if (raw === 0) { return { flashKiB: 384, protectionOk: true }; }
        if (raw === 1) { return { flashKiB: 256, protectionOk: true }; }
        throw new Error(`Invalid STM32L1 category-4 flash size code (${raw}); expected 0 (384 KiB) or 1 (256 KiB).`);
    }
    // The low bits encode a word count minus one, so 0xffff can be valid here.
    if ((rawValue & WB0_PROTECTION_MASK) !== 0) {
        throw new Error(`Target flash protection/SWD restriction bits set (0x${(rawValue & WB0_PROTECTION_MASK).toString(16)}).`);
    }
    const bytes = ((rawValue & 0xffff) + 1) * 4;
    if (bytes % 1024 !== 0) {
        throw new Error(`Packed flash size (${bytes} bytes) is not 1 KiB aligned.`);
    }
    const kib = bytes / 1024;
    if (kib < 8 || kib > 4096) {
        throw new Error(`Decoded packed flash size (${kib} KiB) is out of supported range.`);
    }
    return { flashKiB: kib, protectionOk: true };
}

// Require the final newline for live RSP output so a truncated reply cannot pass.
function parseMagicInfo(output, { requireNewline = false } = {}) {
    if (typeof output !== 'string' || !output.includes(MAGIC_INFO_PREFIX)) { return undefined; }
    const normalized = output.replaceAll('\r', '');
    const startIdx = normalized.indexOf(MAGIC_INFO_PREFIX);
    // Ignore a prefix embedded in unrelated console text.
    if (startIdx > 0 && normalized[startIdx - 1] !== '\n') {
        const nlPrefix = normalized.indexOf(`\n${MAGIC_INFO_PREFIX}`);
        if (nlPrefix < 0) { return undefined; }
    }
    const lineStart = startIdx === 0 || normalized[startIdx - 1] === '\n'
        ? startIdx
        : normalized.indexOf(`\n${MAGIC_INFO_PREFIX}`) + 1;
    const nlIdx = normalized.indexOf('\n', lineStart);
    if (requireNewline && nlIdx < 0) {
        throw new Error('Probe MAGIC_INFO_V1 reply was truncated before newline.');
    }
    const line = nlIdx >= 0 ? normalized.slice(lineStart, nlIdx) : normalized.slice(lineStart);
    if (Buffer.byteLength(line, 'utf8') > MAX_MAGIC_INFO_LINE_BYTES) {
        throw new Error(`Probe MAGIC_INFO_V1 reply exceeds ${MAX_MAGIC_INFO_LINE_BYTES} byte line limit.`);
    }
    const raw = line.slice(MAGIC_INFO_PREFIX.length).trim();
    if (!raw) {
        throw new Error('Probe MAGIC_INFO_V1 reply is empty.');
    }
    let data;
    try { data = JSON.parse(raw); }
    catch { throw new Error('Probe MAGIC_INFO_V1 reply is not valid JSON.'); }
    if (!data || typeof data !== 'object' || data.proto !== 1) {
        throw new Error(`Unsupported MAGIC_INFO protocol version: ${data?.proto}.`);
    }
    const probe = data.probe ?? {};
    const caps = Array.isArray(probe.caps)
        ? [...new Set(probe.caps.filter(c => typeof c === 'string' && /^[a-z0-9-]+$/i.test(c)).map(c => c.toLowerCase()))]
        : [];
    const t = data.target;
    if (!t || typeof t !== 'object') { throw new Error('MAGIC_INFO_V1 is missing target details.'); }
    if (typeof t.attached !== 'boolean' || typeof t.map_valid !== 'boolean' || typeof t.can_flash !== 'boolean') {
        throw new Error('MAGIC_INFO_V1 target must provide boolean attached, map_valid, and can_flash flags.');
    }
    if (!VALID_UID_STATUS.has(t.uid_status)) {
        throw new Error(`MAGIC_INFO_V1 has invalid uid_status: ${t.uid_status}.`);
    }
    const cpuid = parseUint32(t.cpuid);
    if (t.attached && cpuid === undefined) {
        throw new Error('MAGIC_INFO_V1 attached target is missing a valid CPUID.');
    }
    const deviceId = t.device_id === null || t.device_id === undefined ? undefined : parseUint32(t.device_id);
    if (t.device_id !== null && t.device_id !== undefined && deviceId === undefined) {
        throw new Error('MAGIC_INFO_V1 has invalid device_id.');
    }

    let identity;
    if (t.identity !== undefined && t.identity !== null) {
        identity = validateIdentityDescriptor(t.identity);
    }

    let uid;
    let uidFormat;
    if (t.uid_status === 'ok') {
        const spec = uidSpec(t.uid_format);
        if (!spec) {
            throw new Error(`Unsupported UID format '${t.uid_format}'. Expected '${UID_FORMAT_96}' or '${UID_FORMAT_64}'.`);
        }
        if (identity && identity.uidWords !== spec.words) {
            throw new Error(`UID format '${t.uid_format}' (${spec.words} words) does not match identity.uid_words (${identity.uidWords}).`);
        }
        if (!isValidUid(t.uid, t.uid_format)) {
            throw new Error(`MAGIC_INFO_V1 reported uid_status=ok but supplied an invalid ${spec.hexLength}-hex UID for '${t.uid_format}'.`);
        }
        uid = t.uid;
        uidFormat = t.uid_format;
    }

    const optInt = (value, name) => {
        if (value === null || value === undefined) { return undefined; }
        if (!Number.isSafeInteger(value) || value < 0) { throw new Error(`MAGIC_INFO_V1 has invalid ${name}.`); }
        return value;
    };

    return {
        proto: 1,
        probe: {
            fw: typeof probe.fw === 'string' ? probe.fw.trim() : undefined,
            caps
        },
        target: {
            attached: t.attached,
            driver: typeof t.driver === 'string' ? t.driver.trim() : '',
            family: typeof t.family === 'string' && t.family.trim() ? t.family.trim() : undefined,
            cpuid,
            deviceId,
            flashMapKiB: optInt(t.flash_map_kib, 'flash_map_kib'),
            flashSignatureKiB: optInt(t.flash_signature_kib, 'flash_signature_kib'),
            flashUsableKiB: optInt(t.flash_usable_kib, 'flash_usable_kib'),
            mapValid: t.map_valid,
            canFlash: t.can_flash,
            uidStatus: t.uid_status,
            uidFormat,
            uid,
            identity,
            error: typeof t.error === 'string' && t.error.trim() ? t.error.trim() : undefined
        }
    };
}

// Some drivers advertise more flash than is physically present on the device.
function reconcileFlashBounds({ mapFlashBytes, signatureKiB, usableKiB, flashSizeEncoding }) {
    if (flashSizeEncoding === 'none') {
        return {
            flashMapKiB: 0,
            flashSignatureKiB: undefined,
            flashKiB: 0,
            flashBytes: 0,
            clamped: false
        };
    }
    if (!Number.isSafeInteger(mapFlashBytes) || mapFlashBytes < 1024 || mapFlashBytes % 1024 !== 0) {
        throw new Error('Invalid flash memory-map length.');
    }
    const flashMapKiB = Math.round(mapFlashBytes / 1024);
    let boundedKiB = flashMapKiB;
    let verifiedSignatureKiB;

    if (signatureKiB !== undefined && signatureKiB !== null) {
        if (!Number.isSafeInteger(signatureKiB) || signatureKiB < 8 || signatureKiB > 4096 || signatureKiB === 0xffff) {
            throw new Error(`Invalid target flash size signature (${signatureKiB}). Check RDP protection or target wiring.`);
        }
        if (flashSizeEncoding === 'fixed-64k' && signatureKiB !== 64) {
            throw new Error(`fixed-64k target must report 64 KiB flash signature (got ${signatureKiB} KiB).`);
        }
        if (flashSizeEncoding === 'l1-category4' && signatureKiB !== 256 && signatureKiB !== 384) {
            throw new Error(`l1-category4 target must report 256 or 384 KiB flash signature (got ${signatureKiB} KiB).`);
        }
        if (signatureKiB > flashMapKiB) {
            throw new Error(`Target flash signature (${signatureKiB} KiB) exceeds probe memory map (${flashMapKiB} KiB).`);
        }
        verifiedSignatureKiB = signatureKiB;
        boundedKiB = Math.min(flashMapKiB, signatureKiB);
    }

    let effectiveKiB = boundedKiB;
    if (usableKiB !== undefined && usableKiB !== null) {
        if (!Number.isSafeInteger(usableKiB) || usableKiB < 8 || usableKiB > boundedKiB) {
            throw new Error(`Probe flash_usable_kib (${usableKiB}) exceeds verified flash limit (${boundedKiB} KiB).`);
        }
        effectiveKiB = Math.min(boundedKiB, usableKiB);
    }

    return {
        flashMapKiB,
        flashSignatureKiB: verifiedSignatureKiB,
        flashKiB: effectiveKiB,
        flashBytes: effectiveKiB * 1024,
        clamped: effectiveKiB < flashMapKiB
    };
}

function assertTargetFlashable(target) {
    if (!target || typeof target !== 'object') {
        throw new Error('Target identity is missing.');
    }
    if (target.error === IDENTITY_REQUIRED_ERROR) {
        throw new Error('Target requires identity-v1 metadata negotiation (identity_metadata_client_required); update probe or re-inspect with identity-v1.');
    }
    if (target.error) {
        throw new Error(`Target cannot be programmed: ${target.error}`);
    }
    if (target.attached === false) {
        throw new Error('Target is not attached; programming aborted.');
    }
    if (target.mapValid === false) {
        throw new Error('Probe reported an invalid target memory map; programming aborted.');
    }
    if (target.identity?.flashSizeEncoding === 'none') {
        throw new Error(`Target '${target.driver || 'MCU'}' has no internal flash (no_internal_flash); managed flash is not supported.`);
    }
    if (target.canFlash === false) {
        throw new Error(`Probe driver '${target.driver || 'target'}' does not support flash programming (attach-only).`);
    }
    if (target.uidStatus === 'read_error') {
        throw new Error('Failed to read target factory UID (check readout protection / RDP or TrustZone); programming aborted.');
    }
    if (target.identity && target.uidStatus !== 'ok') {
        throw new Error(`Target with identity descriptor requires uid_status='ok' before managed flash (got '${target.uidStatus}').`);
    }
    if (target.mode === 'memory-map' && !target.identity && target.uid &&
        (target.uidBase === undefined || target.dbgmcuAddr === undefined ||
            (target.flashSizeAddr != null && !target.flashSignatureKiB))) {
        throw new Error('Missing legacy UID or flash signature guard information. Use identity-v1 firmware.');
    }
    const flashBytes = target.flashBytes ?? (Number.isSafeInteger(target.flashKiB) ? target.flashKiB * 1024 : 0);
    if (!Number.isSafeInteger(flashBytes) || flashBytes < 1024) {
        throw new Error('Target has no valid internal flash range; programming aborted.');
    }
}

/**
 * @brief Build the register checks to repeat in the session that will access flash.
 * @param target Inspected device with a validated identity descriptor.
 * @returns Ordered reads with byte widths, masks and expected values.
 * @throws If the descriptor cannot establish safe flash access.
 */
function buildDescriptorGuardPlan(target) {
    assertTargetFlashable(target);
    const id = validateIdentityDescriptor(target.identity);
    if (!Number.isSafeInteger(target.cpuid) || target.cpuid < 0 || target.cpuid > 0xffffffff) {
        throw new Error('Target CPUID is missing for identity guard.');
    }
    if (!Number.isSafeInteger(target.deviceId) || target.deviceId < 0 || target.deviceId > 0xffffffff) {
        throw new Error('Target raw device_id is missing for identity guard.');
    }
    const expectedFormat = uidFormatForWords(id.uidWords);
    if (target.uidFormat && target.uidFormat !== expectedFormat) {
        throw new Error(`Target UID format '${target.uidFormat}' does not match descriptor uid_words=${id.uidWords}.`);
    }
    if (!isValidUid(target.uid, expectedFormat)) {
        throw new Error(`Target UID is invalid for ${expectedFormat}.`);
    }

    const checks = [];
    const add = (address, bytes, mask, expected, kind) => {
        if (!Number.isSafeInteger(address) || address < 0 || address > 0xffffffff ||
            (bytes !== 2 && bytes !== 4) || address % bytes !== 0 || address + bytes > 0x100000000) {
            throw new Error(`Invalid guard read alignment or bounds for ${kind} at 0x${Number(address).toString(16)}.`);
        }
        checks.push({ address, bytes, mask: mask >>> 0, expected: expected >>> 0, kind });
    };

    add(CPUID_ADDR, 4, 0xffffffff, target.cpuid, 'cpuid');
    add(id.deviceAddr, 4, 0xffffffff, target.deviceId, 'device');
    for (let word = 0; word < id.uidWords; word++) {
        const expectedWord = Number.parseInt(target.uid.slice(word * 8, word * 8 + 8), 16);
        add(id.uidAddr + word * 4, 4, 0xffffffff, expectedWord, 'uid');
    }

    const kib = target.flashSignatureKiB;
    if (!Number.isSafeInteger(kib) || kib < 8 || kib > 4096) {
        throw new Error(`Verified flash_signature_kib is required for descriptor guard (got ${kib}).`);
    }

    switch (id.flashSizeEncoding) {
        case 'kib':
            add(id.flashSizeAddr, 2, 0xffff, kib, 'size');
            break;
        case 'low-byte-kib':
            if (kib > 0xff) { throw new Error(`low-byte-kib signature (${kib} KiB) exceeds 8-bit range.`); }
            add(id.flashSizeAddr, 2, 0xff, kib, 'size');
            break;
        case 'l1-category4':
            if (kib !== 256 && kib !== 384) {
                throw new Error(`l1-category4 signature must be 256 or 384 KiB (got ${kib}).`);
            }
            add(id.flashSizeAddr, 2, 0xffff, kib === 384 ? 0 : 1, 'size');
            break;
        case 'words-minus-one': {
            const expectedWordsMinusOne = kib * 256 - 1;
            if (!Number.isSafeInteger(expectedWordsMinusOne) || expectedWordsMinusOne < 0 || expectedWordsMinusOne > 0xffff) {
                throw new Error(`words-minus-one signature (${kib} KiB) exceeds 16-bit word-count field.`);
            }
            add(id.flashSizeAddr, 4, 0xffff, expectedWordsMinusOne, 'size');
            add(id.flashSizeAddr, 4, WB0_PROTECTION_MASK, 0, 'protection');
            break;
        }
        case 'fixed-64k':
            if (kib !== 64) { throw new Error(`fixed-64k guard requires 64 KiB (got ${kib}).`); }
            if ((target.deviceId & 0xfff) !== H7RS_DEV_ID) {
                throw new Error(`fixed-64k guard requires DEV_ID 0x${H7RS_DEV_ID.toString(16)} (got 0x${(target.deviceId & 0xfff).toString(16)}).`);
            }
            // Fixed-size parts have no size register. The device ID check identifies this layout.
            break;
        case 'none':
            throw new Error('Target has no internal flash (encoding=none); guard cannot permit managed flash.');
        default:
            throw new Error(`Unsupported flash signature encoding: ${id.flashSizeEncoding}.`);
    }
    return checks;
}

function verifyGuardPlan(checks, read) {
    for (const item of checks) {
        const actual = read(item.address, item.bytes);
        if (!Number.isSafeInteger(actual) || actual < 0 || actual > 0xffffffff) {
            throw new Error(`Target ${item.kind} read failed at 0x${item.address.toString(16)}; operation aborted.`);
        }
        if (((actual & item.mask) >>> 0) !== item.expected) {
            throw new Error(`Target ${item.kind} changed at 0x${item.address.toString(16)}; operation aborted.`);
        }
    }
}

function formatGdbGuards(checks) {
    return checks.flatMap(item => {
        const ctype = item.bytes === 2 ? 'unsigned short' : 'unsigned int';
        const expr = `*(${ctype} *)0x${item.address.toString(16)}`;
        const fullMask = item.bytes === 2 ? 0xffff : 0xffffffff;
        const lhs = item.mask === fullMask ? expr : `(${expr} & 0x${item.mask.toString(16)})`;
        const rhs = item.kind === 'size' && item.mask === 0xffff && item.bytes === 2 && item.expected <= 4096
            ? String(item.expected)
            : `0x${item.expected.toString(16)}`;
        return [
            `if (${lhs} != ${rhs})`,
            '  echo Target identity changed; operation aborted\\n',
            '  quit 1',
            'end'
        ];
    });
}

module.exports = {
    CPUID_ADDR,
    UID_FORMAT,
    UID_FORMAT_96,
    UID_FORMAT_64,
    SUPPORTED_UID_FORMATS,
    MAGIC_INFO_PREFIX,
    MAX_MAGIC_INFO_LINE_BYTES,
    IDENTITY_SCHEMA,
    IDENTITY_CAP,
    IDENTITY_REQUIRED_ERROR,
    FLASH_SIZE_ENCODINGS,
    H7RS_DEV_ID,
    WB0_PROTECTION_MASK,
    parseUint32,
    formatHex32,
    uidFormatForWords,
    uidSpec,
    isValidUid,
    formatUidWords,
    validateIdentityDescriptor,
    serializeIdentityDescriptor,
    decodeFlashSignature,
    parseMagicInfo,
    reconcileFlashBounds,
    assertTargetFlashable,
    buildDescriptorGuardPlan,
    verifyGuardPlan,
    formatGdbGuards
};
