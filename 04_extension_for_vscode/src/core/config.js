/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file config.js @brief Validate host settings and resolve local ARM tool paths. */
const fs = require('node:fs');
const path = require('node:path');

function integer(value, name, minimum, maximum) {
    if (!Number.isInteger(value) || value < minimum || value > maximum) {
        throw new Error(`${name} must be an integer from ${minimum} to ${maximum}.`);
    }
    return value;
}

// The setting is in bytes. The live erase map imposes a second alignment check.
function parseFlashOffset(input) {
    if (input === undefined || input === null || input === '') { return 0; }
    let value;
    if (typeof input === 'number') { value = input; }
    else if (typeof input === 'string') {
        const text = input.trim();
        if (!text) { return 0; }
        value = /^0x[0-9a-fA-F]+$/.test(text) ? Number.parseInt(text.slice(2), 16) :
            /^\d+$/.test(text) ? Number.parseInt(text, 10) : NaN;
    } else {
        value = NaN;
    }
    if (!Number.isSafeInteger(value) || value < 0 || value > 0x100000 || value % 0x400 !== 0) {
        throw new Error('Flash offset must be 0 or a 1 KiB-aligned offset (multiple of 0x400) up to 0x100000.');
    }
    return value;
}

function validateSettings(input = {}) {
    const host = input.host ?? '192.168.4.1';
    if (typeof host !== 'string' || host.length > 253 ||
        !/^[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?$/.test(host)) {
        throw new Error('Probe host must be an IPv4 address or DNS name, without spaces or commands.');
    }
    if (input.connectUnderReset !== undefined && typeof input.connectUnderReset !== 'boolean') {
        throw new Error('connectUnderReset must be a boolean.');
    }
    const rawProbeId = input.probeId ?? '';
    if (typeof rawProbeId !== 'string') {
        throw new Error('Probe ID must be a string.');
    }
    const probeId = rawProbeId.trim().toLowerCase();
    if (probeId && !/^[a-z0-9][a-z0-9-]{2,31}$/.test(probeId)) {
        throw new Error('Probe ID must be 3 to 32 letters, digits or hyphens.');
    }
    return {
        host,
        // This port belongs to the probe. The local gateway gets a temporary port.
        port: integer(input.port ?? 2022, 'TCP port', 1, 65535),
        probeId,
        discoveryPort: integer(input.discoveryPort ?? 2023, 'Discovery UDP port', 1, 65535),
        liveWatchPort: integer(input.liveWatchPort ?? 2024, 'Live Watch TCP port', 1, 65535),
        liveWatchRateHz: integer(input.liveWatchRateHz ?? 5, 'Live Watch rate (Hz)', 1, 20),
        flashOffset: parseFlashOffset(input.flashOffset),
        clockHz: integer(input.clockHz ?? 400000, 'SWD frequency', 1000, 8000000),
        targetIndex: integer(input.targetIndex ?? 1, 'Target index', 1, 16),
        connectUnderReset: input.connectUnderReset ?? false,
        remoteTimeoutSeconds: integer(input.remoteTimeoutSeconds ?? 15, 'Remote timeout', 1, 120),
        operationTimeoutSeconds: integer(input.operationTimeoutSeconds ?? 120, 'Operation timeout', 5, 600)
    };
}

// Expand workspace and environment paths without executing VS Code commands.
function resolveFile(value, workspaceFolder, environment = process.env) {
    if (typeof value !== 'string' || !value || /[\r\n\0]/.test(value)) {
        throw new Error('Choose a local file path without control characters.');
    }
    let expanded = value.replace(/\$\{env:([^}]+)\}/g, (_, key) => {
        if (!environment[key]) { throw new Error(`Environment variable ${key} is not set.`); }
        return environment[key];
    });
    if (expanded.includes('${workspaceFolder}')) {
        if (!workspaceFolder) { throw new Error('Open a workspace folder to resolve ${workspaceFolder}.'); }
        expanded = expanded.replaceAll('${workspaceFolder}', workspaceFolder);
    }
    if (expanded.includes('${') || /[\r\n\0]/.test(expanded)) {
        throw new Error('The file path contains an unsupported variable or control character.');
    }
    if (!path.isAbsolute(expanded)) {
        if (!workspaceFolder) { throw new Error('Use an absolute path when no workspace folder is open.'); }
        expanded = path.resolve(workspaceFolder, expanded);
    }
    return expanded;
}

function requireFile(file) {
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
        throw new Error(`File does not exist: ${file}`);
    }
    return file;
}

function resolveGdb(configuredPath, workspaceFolder) {
    if (configuredPath && /[\\/$]/.test(configuredPath)) { return requireFile(resolveFile(configuredPath, workspaceFolder)); }
    const executable = process.platform === 'win32' ? 'arm-none-eabi-gdb.exe' : 'arm-none-eabi-gdb';
    for (const directory of (process.env.PATH ?? '').split(path.delimiter)) {
        const name = configuredPath ? configuredPath + (process.platform === 'win32' && !configuredPath.endsWith('.exe') ? '.exe' : '') : executable;
        const candidate = path.join(directory, name);
        if (fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()) { return candidate; }
    }
    if (configuredPath) { return requireFile(resolveFile(configuredPath, workspaceFolder)); }
    if (process.platform === 'win32' && fs.existsSync('C:/ST')) {
        const installations = fs.readdirSync('C:/ST').filter(name => /^STM32CubeCLT/i.test(name))
            .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        for (const installation of installations) {
            const candidate = path.join('C:/ST', installation, 'GNU-tools-for-STM32/bin', executable);
            if (fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()) { return candidate; }
        }
    }
    // ST can provide GDB through its VS Code bundle without adding it to PATH.
    const bundleRoots = [process.env.LOCALAPPDATA, process.env.HOME]
        .filter(Boolean)
        .flatMap(root => ['gnu-gdb-for-stm32', 'gnu-tools-for-stm32']
            .map(bundle => path.join(root, 'stm32cube', 'bundles', bundle)));
    for (const root of bundleRoots) {
        if (!fs.existsSync(root)) { continue; }
        const versions = fs.readdirSync(root).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
        for (const version of versions) {
            const candidate = path.join(root, version, 'bin', executable);
            if (fs.statSync(candidate, { throwIfNoEntry: false })?.isFile()) { return candidate; }
        }
    }
    throw new Error('ARM GDB was not found. Set MAGIC Probe: Gdb Path to arm-none-eabi-gdb.');
}

function formatClockHz(hz) {
    if (!Number.isFinite(hz) || hz <= 0) { return '400 kHz'; }
    if (hz >= 1000000) {
        const mhz = hz / 1000000;
        return `${Number.isInteger(mhz) ? mhz : Number(mhz.toFixed(2))} MHz`;
    }
    if (hz >= 1000) {
        const khz = hz / 1000;
        return `${Number.isInteger(khz) ? khz : Number(khz.toFixed(1))} kHz`;
    }
    return `${hz} Hz`;
}

module.exports = { validateSettings, parseFlashOffset, resolveFile, requireFile, resolveGdb, formatClockHz };
