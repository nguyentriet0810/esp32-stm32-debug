/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const path = require('node:path');
const { identity } = require('../core/backup');
const { CPUID_ADDR, CPUID_MASK, CORE_M0P, resolveTargetProfile } = require('../core/targets');
const {
    UID_FORMAT_64,
    assertTargetFlashable,
    buildDescriptorGuardPlan,
    formatGdbGuards
} = require('./target-info');
/** @file workflows.js @brief Generate reviewable BMD/ARM GDB command files without a shell. */
// MAGIC_ markers separate script results from normal GDB output.
function quoteGdb(value) {
    // A newline in a path would start another GDB command.
    if (typeof value !== 'string' || /[\0\r\n]/.test(value)) { throw new Error('Invalid GDB path.'); }
    return `"${value.replaceAll('\\', '/').replaceAll('"', '\\"')}"`;
}

function connectCommands(config, elf) {
    const lines = ['set pagination off', 'set confirm off', `set remotetimeout ${config.remoteTimeoutSeconds}`,
        'set mem inaccessible-by-default off'];
    if (elf) { lines.push(`file ${quoteGdb(elf)}`); }
    lines.push(`target extended-remote ${config.host}:${config.port}`,
        `monitor connect_rst ${config.connectUnderReset ? 'enable' : 'disable'}`,
        `monitor frequency ${config.clockHz}`);
    return lines;
}

function scanCommands(config) {
    return [...connectCommands(config), 'echo MAGIC_SCAN_BEGIN\\n', 'monitor swd_scan',
        'echo MAGIC_SCAN_END\\n', 'quit'].join('\n') + '\n';
}

function checkCommands(config) {
    return [...connectCommands(config), 'monitor version', 'echo MAGIC_CONNECTION_OK\\n', 'quit'].join('\n') + '\n';
}

// Choose register addresses only after identifying the target family.
function inspectCommands(config) {
    return [
        ...connectCommands(config),
        'monitor swd_scan',
        `attach ${config.targetIndex}`,
        `set $cpuid = *(unsigned int *)0x${CPUID_ADDR.toString(16)}`,
        `if (($cpuid & 0x${CPUID_MASK.toString(16)}) == 0x${CORE_M0P.toString(16)})`,
        '  set $devid = *(unsigned int *)0x40015800',
        'else',
        '  set $devid = *(unsigned int *)0xe0042000',
        'end',
        'set $dev = $devid & 0xfff',
        'printf "MAGIC_CPUID=0x%08x\\n", $cpuid',
        'printf "MAGIC_DEVICE_ID=0x%08x\\n", $devid',
        'if ($dev == 0x410)',
        '  printf "MAGIC_FLASH_KIB=%u\\n", *(unsigned short *)0x1ffff7e0',
        '  printf "MAGIC_UID=%08x%08x%08x\\n", *(unsigned int *)0x1ffff7e8, *(unsigned int *)0x1ffff7ec, *(unsigned int *)0x1ffff7f0',
        'else',
        '  if ($dev == 0x413 || $dev == 0x423 || $dev == 0x431 || $dev == 0x433)',
        '    printf "MAGIC_FLASH_KIB=%u\\n", *(unsigned short *)0x1fff7a22',
        '    printf "MAGIC_UID=%08x%08x%08x\\n", *(unsigned int *)0x1fff7a10, *(unsigned int *)0x1fff7a14, *(unsigned int *)0x1fff7a18',
        '  else',
        '    if ($dev == 0x460 || $dev == 0x466 || $dev == 0x467 || $dev == 0x468 || $dev == 0x469 || $dev == 0x479)',
        '      printf "MAGIC_FLASH_KIB=%u\\n", *(unsigned short *)0x1fff75e0',
        '      printf "MAGIC_UID=%08x%08x%08x\\n", *(unsigned int *)0x1fff7590, *(unsigned int *)0x1fff7594, *(unsigned int *)0x1fff7598',
        '    else',
        '      printf "MAGIC_UNSUPPORTED_DEV=0x%03x\\n", $dev',
        '      detach',
        '      quit 1',
        '    end',
        '  end',
        'end',
        'detach',
        'echo MAGIC_INSPECT_OK\\n',
        'quit'
    ].join('\n') + '\n';
}

// GDB dump paths use simple basenames relative to the job directory.
function dumpFile(file) {
    const name = path.basename(file);
    if (!/^[a-zA-Z0-9_.-]+$/.test(name)) { throw new Error('GDB dump filenames must be generated safe basenames.'); }
    return name;
}

function metadataCommand(target) {
    if (target?.magicInfoMode === 'identity-v1' || (target?.source === 'magic_info' && target?.identity)) {
        return ['monitor magic_info identity-v1'];
    }
    if (target?.source === 'magic_info') {
        return ['monitor magic_info'];
    }
    return [];
}

// The user can swap boards after inspection. Recheck the target in each GDB job.
function targetGuards(target) {
    assertTargetFlashable(target);
    if (target.identity) {
        return formatGdbGuards(buildDescriptorGuardPlan(target));
    }
    const chip = identity(target);
    if (chip.uidFormat === UID_FORMAT_64) {
        throw new Error('UID64 target requires target.identity descriptor to generate safe guards.');
    }
    const profile = resolveTargetProfile(target);
    const checks = [
        [`*(unsigned int *)0x${CPUID_ADDR.toString(16)}`, `0x${chip.cpuid.toString(16)}`]
    ];
    if (chip.uid) {
        if (profile.dbgmcuAddr !== undefined && chip.deviceId !== undefined) {
            checks.push([`*(unsigned int *)0x${profile.dbgmcuAddr.toString(16)}`, `0x${chip.deviceId.toString(16)}`]);
        }
        const expectedSigKiB = target.flashSignatureKiB ?? (!profile.dynamic ? chip.flashKiB : undefined);
        if (profile.flashSizeAddr !== undefined && profile.flashSizeAddr !== null && expectedSigKiB !== undefined) {
            checks.push([`*(unsigned short *)0x${profile.flashSizeAddr.toString(16)}`, expectedSigKiB]);
        }
        if (profile.uidBase !== undefined) {
            for (const [index, offset] of [0, 4, 8].entries()) {
                checks.push([`*(unsigned int *)0x${(profile.uidBase + offset).toString(16)}`, `0x${chip.uid.slice(index * 8, index * 8 + 8)}`]);
            }
        }
    }
    return checks.flatMap(([address, expected]) => [`if (${address} != ${expected})`,
        '  echo Target identity changed; operation aborted\\n', '  quit 1', 'end']);
}

function backupCommands(config, target, file) {
    assertTargetFlashable(target);
    const start = target.flashStart ?? target.identity?.flashStart ?? 0x08000000;
    const length = target.flashBytes ?? target.flashKiB * 1024;
    const startHex = start.toString(16).padStart(8, '0');
    const endHex = (start + length).toString(16);
    return [...connectCommands(config), 'monitor swd_scan', `attach ${config.targetIndex}`,
        ...metadataCommand(target), ...targetGuards(target), `dump binary memory ${dumpFile(file)} 0x${startHex} 0x${endHex}`,
        'detach', 'echo MAGIC_BACKUP_OK\\n', 'quit'].join('\n') + '\n';
}

function eraseCommands(config, target) {
    assertTargetFlashable(target);
    return [...connectCommands(config), 'monitor swd_scan', `attach ${config.targetIndex}`,
        ...metadataCommand(target), ...targetGuards(target), 'monitor erase_mass',
        'detach', 'echo MAGIC_ERASE_OK\\n', 'quit'].join('\n') + '\n';
}

// A full-bank restore can be blank. Only run a valid reset vector.
function flashCommands(config, image, target, files) {
    assertTargetFlashable(target);
    const startHex = image.start.toString(16).padStart(8, '0');
    const postVerify = image.bootable !== false && Number.isSafeInteger(image.resetAddress)
        ? [`hbreak *0x${image.resetAddress.toString(16)}`, 'run', 'delete breakpoints']
        : [];
    return [...connectCommands(config, files.elf), 'monitor swd_scan', `attach ${config.targetIndex}`,
        ...metadataCommand(target), ...targetGuards(target), 'load', 'compare-sections',
        `dump binary memory ${dumpFile(files.readback)} 0x${startHex} 0x${image.end.toString(16)}`,
        ...postVerify, 'detach',
        'echo MAGIC_FLASH_DONE\\n', 'quit'].join('\n') + '\n';
}

function parseTargetTable(output) {
    const clean = output.replaceAll('\r', '');
    const block = clean.split('Available Targets:')[1] ?? '';
    const targets = [];
    for (const line of block.split('\n')) {
        const match = /^\s*(\d+)\s+(\*)?\s*(\S.*)$/.exec(line);
        if (match && Number(match[1]) >= 1 && Number(match[1]) <= 16) {
            targets.push({ index: Number(match[1]), attached: Boolean(match[2]), driver: match[3].trim() });
        }
    }
    if (!targets.length) { throw new Error('SWD scan found no target. Check target power, GND and SWD wiring; see Output.'); }
    return targets;
}

function parseScan(output) {
    const clean = output.replaceAll('\r', '');
    // GDB monitor output and echo markers use different pipes. Their arrival order
    // can interleave, so a valid target row may arrive after MAGIC_SCAN_END.
    const complete = clean.includes('MAGIC_SCAN_BEGIN\n') && clean.includes('MAGIC_SCAN_END');
    return parseTargetTable(complete ? clean : '');
}

function parseInspection(output) {
    const read = (name, radix) => {
        const match = new RegExp(`${name}=(0x[0-9a-fA-F]+|[0-9]+)`).exec(output);
        if (!match) { throw new Error('GDB did not return a complete target identity. See Output.'); }
        return Number.parseInt(match[1], radix);
    };
    if (!output.includes('MAGIC_INSPECT_OK')) { throw new Error('Target inspection did not complete.'); }
    const uid = /MAGIC_UID=([0-9a-fA-F]{24})(?![0-9a-fA-F])/.exec(output)?.[1].toLowerCase();
    if (!uid) { throw new Error('GDB did not return the STM32 factory UID. See Output.'); }
    return { cpuid: read('MAGIC_CPUID', 16), deviceId: read('MAGIC_DEVICE_ID', 16),
        flashKiB: read('MAGIC_FLASH_KIB', 10), uid };
}

module.exports = { quoteGdb, connectCommands, scanCommands, checkCommands, inspectCommands,
    metadataCommand, targetGuards, backupCommands, eraseCommands, flashCommands, parseTargetTable, parseScan, parseInspection };
