/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file rsp.js @brief Bootstrap a GDB connection and inspect targets over acknowledged RSP. */
const { createTransport } = require('./transport');
const { parseTargetTable } = require('./workflows');
const { unescapeRsp, selectPrimaryFlashRegion, parseMemoryMapXml } = require('./memory-map');
const {
    UID_FORMAT_96,
    IDENTITY_CAP,
    formatUidWords,
    parseMagicInfo,
    reconcileFlashBounds,
    buildDescriptorGuardPlan
} = require('./target-info');
const { CPUID_ADDR, resolveStm32FamilyByDriver } = require('../core/targets');

function packet(payload) {
    const data = Buffer.from(payload, 'ascii');
    const checksum = data.reduce((sum, byte) => (sum + byte) & 255, 0);
    return Buffer.concat([Buffer.from('$'), data, Buffer.from(`#${checksum.toString(16).padStart(2, '0')}`)]);
}

class BootstrapClient {
    constructor(socket, { timeoutMs = 15000, onOutput = () => {} } = {}) {
        this.socket = socket;
        this.timeoutMs = timeoutMs;
        this.onOutput = onOutput;
        this.buffer = Buffer.alloc(0);
        this.pending = undefined;
        this.receive = chunk => this.consume(chunk);
        this.fail = error => this.reject(error instanceof Error ? error : new Error('Probe connection closed.'));
        socket.on('data', this.receive);
        socket.on('error', this.fail);
        socket.on('close', this.fail);
    }
    reject(error) { this.pending?.reject(error); }
    // TCP can split one packet or deliver several in a single read.
    consume(chunk) {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        if (this.buffer.length > 1024 * 1024) { this.reject(new Error('Probe RSP reply exceeded 1 MiB.')); return; }
        while (this.buffer.length) {
            if (this.buffer[0] === 43) { this.buffer = this.buffer.subarray(1); continue; }
            if (this.buffer[0] === 45) {
                this.buffer = this.buffer.subarray(1);
                if (this.pending && ++this.pending.retries <= 3) { this.socket.write(this.pending.packet); }
                else { this.reject(new Error('Probe rejected the RSP checksum repeatedly.')); }
                continue;
            }
            if (this.buffer[0] !== 36) { this.reject(new Error('Unexpected data during probe initialization.')); return; }
            const end = this.buffer.indexOf(35, 1);
            if (end < 0 || this.buffer.length < end + 3) { return; }
            const data = this.buffer.subarray(1, end);
            const expected = this.buffer.subarray(end + 1, end + 3).toString('ascii');
            this.buffer = this.buffer.subarray(end + 3);
            const checksum = data.reduce((sum, byte) => (sum + byte) & 255, 0).toString(16).padStart(2, '0');
            if (checksum !== expected.toLowerCase()) { this.socket.write('-'); continue; }
            this.socket.write('+');
            const reply = data.toString('ascii');
            // A console packet can end mid-character. Join the raw bytes before decoding the reply.
            if (/^O(?:[0-9a-fA-F]{2})*$/.test(reply)) {
                const rawBytes = Buffer.from(reply.slice(1), 'hex');
                if (this.pending) { this.pending.outputChunks.push(rawBytes); }
                if (rawBytes.length) { this.onOutput(rawBytes.toString('utf8')); }
            } else if (this.pending) {
                const output = Buffer.concat(this.pending.outputChunks).toString('utf8');
                this.pending.resolve({ reply, output });
            }
        }
    }
    // Only one request may own the accumulated console output at a time.
    async requestWithOutput(command) {
        if (this.pending) { throw new Error('Concurrent bootstrap RSP requests are not supported.'); }
        if (this.socket.destroyed) { throw new Error('Probe connection is closed.'); }
        try {
            return await new Promise((resolve, reject) => {
                const timer = setTimeout(() => reject(new Error(`Probe initialization timed out: ${command.slice(0, 24)}`)), this.timeoutMs);
                timer.unref?.();
                this.pending = { packet: packet(command), retries: 0, outputChunks: [],
                    resolve: value => { clearTimeout(timer); resolve(value); },
                    reject: error => { clearTimeout(timer); reject(error); } };
                this.socket.write(this.pending.packet);
            });
        } finally { this.pending = undefined; }
    }
    async request(command) {
        return (await this.requestWithOutput(command)).reply;
    }
    async monitor(command) {
        const { reply, output } = await this.requestWithOutput(`qRcmd,${Buffer.from(command).toString('hex')}`);
        if (reply !== 'OK') {
            const error = new Error(`Probe rejected '${command}': ${reply || 'unsupported'}`);
            error.unsupported = reply === '' && !output;
            throw error;
        }
        return output;
    }
    async readMemory(address, length) {
        const reply = await this.request(`m${address.toString(16)},${length.toString(16)}`);
        if (!reply || /^E[0-9a-fA-F]{2}$/.test(reply) || reply.length !== length * 2 || !/^[0-9a-fA-F]+$/.test(reply)) {
            return undefined;
        }
        return Buffer.from(reply, 'hex');
    }
    async readUInt16LE(address) {
        const buf = await this.readMemory(address, 2);
        return buf ? buf.readUInt16LE(0) : undefined;
    }
    async readUInt32LE(address) {
        const buf = await this.readMemory(address, 4);
        return buf ? buf.readUInt32LE(0) : undefined;
    }
    async readMemoryMap(maxBytes = 65536) {
        let xml = '';
        let offset = 0;
        while (offset < maxBytes) {
            const reply = await this.request(`qXfer:memory-map:read::${offset.toString(16)},3ff`);
            if (!reply && !offset) { return undefined; }
            if (!/^[ml]/.test(reply)) { throw new Error('Invalid or incomplete probe memory-map transfer.'); }
            const chunk = unescapeRsp(reply.slice(1));
            xml += chunk;
            offset += chunk.length;
            if (offset > maxBytes || (!chunk.length && reply[0] === 'm')) { break; }
            if (reply[0] === 'l') { return xml; }
        }
        throw new Error('Incomplete or oversized probe memory-map transfer.');
    }
    // Leave the socket paused until the gateway has installed both directions of the relay.
    handoff() {
        if (this.pending || this.buffer.length) { throw new Error('Cannot hand off an incomplete probe RSP reply.'); }
        this.socket.pause();
        this.socket.off('data', this.receive);
        this.socket.off('error', this.fail);
        this.socket.off('close', this.fail);
    }
}

async function openRspClient(config, { onOutput, signal, transport = createTransport(config) } = {}) {
    const timeoutMs = (config.remoteTimeoutSeconds ?? 15) * 1000;
    const socket = await transport.connect(config, { signal, timeoutMs });
    const abort = () => socket.destroy(new Error('Probe initialization cancelled.'));
    signal?.addEventListener('abort', abort, { once: true });
    const client = new BootstrapClient(socket, { timeoutMs, onOutput });
    return { socket, client, cleanup: () => signal?.removeEventListener('abort', abort) };
}

/**
 * @brief Attach the selected target before handing the connection to GDB.
 * @param config Validated endpoint and SWD settings.
 * @param options Transport, cancellation signal, output handler and optional reset.
 * @returns A paused socket owned by the caller. Setup failures close the socket and reject.
 */
async function initializeProbe(config, { onOutput, signal, reset = false, transport } = {}) {
    const { socket, client, cleanup } = await openRspClient(config, { onOutput, signal, transport });
    try {
        if (signal?.aborted) { throw new Error('Probe initialization cancelled.'); }
        const connected = await client.request('!');
        if (connected !== 'OK') { throw new Error('Probe does not support extended remote debugging.'); }
        await client.monitor(`connect_rst ${config.connectUnderReset ? 'enable' : 'disable'}`);
        await client.monitor(`frequency ${config.clockHz}`);
        await client.monitor('swd_scan');
        const stopped = await client.request(`vAttach;${config.targetIndex.toString(16)}`);
        if (!/^[TS][0-9a-fA-F]{2}/.test(stopped)) { throw new Error(`Unable to attach SWD target ${config.targetIndex}: ${stopped}`); }
        if (reset) {
            const restarted = await client.request('vRun;');
            if (!/^[TS][0-9a-fA-F]{2}/.test(restarted)) { throw new Error(`Probe could not reset and halt the target: ${restarted}`); }
        }
        client.handoff();
        return socket;
    } catch (error) { socket.destroy(); throw error; }
    finally { cleanup(); }
}

async function probeCheckConnection(config, { onOutput, signal, transport } = {}) {
    const started = performance.now();
    const { socket, client, cleanup } = await openRspClient(config, { onOutput, signal, transport });
    try {
        if (signal?.aborted) { throw new Error('Operation cancelled.'); }
        const connected = await client.request('!');
        if (connected !== 'OK') { throw new Error('The endpoint did not identify as a Black Magic Debug probe.'); }
        const output = await client.monitor('version');
        const latencyMs = Math.max(1, Math.round(performance.now() - started));
        if (!output.includes('Black Magic Probe')) {
            throw new Error('The endpoint did not identify as a Black Magic Debug probe.');
        }
        const version = output.replaceAll('\r', '').split('\n').map(line => line.trim()).find(Boolean) ?? 'Black Magic Probe';
        return { endpoint: `${config.probeId ? socket.remoteAddress : config.host}:${socket.remotePort ?? config.port}`, version, latencyMs, output };
    } finally {
        cleanup();
        socket.destroy();
    }
}

async function probeScanTargets(config, { onOutput, signal, transport } = {}) {
    const started = performance.now();
    const { socket, client, cleanup } = await openRspClient(config, { onOutput, signal, transport });
    try {
        if (signal?.aborted) { throw new Error('Operation cancelled.'); }
        const connected = await client.request('!');
        if (connected !== 'OK') { throw new Error('Probe does not support extended remote debugging.'); }
        await client.monitor(`connect_rst ${config.connectUnderReset ? 'enable' : 'disable'}`);
        await client.monitor(`frequency ${config.clockHz}`);
        const output = await client.monitor('swd_scan');
        const latencyMs = Math.max(1, Math.round(performance.now() - started));
        return { targets: parseTargetTable(output), latencyMs, output };
    } finally {
        cleanup();
        socket.destroy();
    }
}

async function probeResetTarget(config, { onOutput = () => {}, signal, transport } = {}) {
    const started = performance.now();
    const { socket, client, cleanup } = await openRspClient(config, { onOutput, signal, transport });
    try {
        if (signal?.aborted) { throw new Error('Operation cancelled.'); }
        const connected = await client.request('!');
        if (connected !== 'OK') { throw new Error('Probe does not support extended remote debugging.'); }
        await client.monitor(`connect_rst ${config.connectUnderReset ? 'enable' : 'disable'}`);
        await client.monitor(`frequency ${config.clockHz}`);
        const scanOut = await client.monitor('swd_scan');
        const targets = parseTargetTable(scanOut);
        const chosen = targets.find(item => item.index === config.targetIndex);
        if (!chosen) { throw new Error(`SWD target ${config.targetIndex} was not found. Run Scan SWD.`); }
        const stopped = await client.request(`vAttach;${config.targetIndex.toString(16)}`);
        if (!/^[TS][0-9a-fA-F]{2}/.test(stopped)) {
            throw new Error(`Unable to attach SWD target ${config.targetIndex}: ${stopped}`);
        }
        const restarted = await client.request('vRun;');
        if (!/^[TS][0-9a-fA-F]{2}/.test(restarted)) {
            throw new Error(`Probe could not reset the target: ${restarted}`);
        }
        await client.request('D').catch(() => {});
        const latencyMs = Math.max(1, Math.round(performance.now() - started));
        return { endpoint: `${config.host}:${config.port}`, driver: chosen.driver, latencyMs };
    } finally {
        cleanup();
        socket.destroy();
    }
}

/**
 * @brief Inspect geometry and identity on the same attached target.
 * @param config Probe endpoint, SWD settings and target index.
 * @param options Output handler, cancellation signal and transport.
 * @returns A promise for target metadata or undefined if the memory map is unsupported.
 * @note Invalid replies reject the promise to prevent unsafe fallback.
 */
async function probeInspectTarget(config, { onOutput = () => {}, signal, transport } = {}) {
    const { socket, client, cleanup } = await openRspClient(config, { onOutput, signal, transport });
    try {
        if (signal?.aborted) { throw new Error('Operation cancelled.'); }
        const connected = await client.request('!');
        if (connected !== 'OK') { throw new Error('Probe rejected extended remote mode during inspection.'); }
        await client.monitor(`connect_rst ${config.connectUnderReset ? 'enable' : 'disable'}`);
        await client.monitor(`frequency ${config.clockHz}`);
        const scanOut = await client.monitor('swd_scan');
        const targets = parseTargetTable(scanOut);
        const chosen = targets.find(item => item.index === config.targetIndex);
        if (!chosen) { throw new Error(`SWD target ${config.targetIndex} was not found. Run Scan SWD.`); }
        const stopped = await client.request(`vAttach;${config.targetIndex.toString(16)}`);
        if (/^E[0-9a-fA-F]{2}$/.test(stopped)) {
            throw new Error(`Unable to attach SWD target ${config.targetIndex}: ${stopped}`);
        }
        if (!/^[TS][0-9a-fA-F]{2}/.test(stopped)) { throw new Error('Unexpected attach reply during inspection.'); }

        // Drivers may finalize the actual flash layout only during attach.
        const xml = await client.readMemoryMap();
        if (xml === undefined) {
            await client.request('D').catch(() => {});
            return undefined;
        }
        const memoryMap = parseMemoryMapXml(xml, { allowEmptyFlash: true });

        let magicInfoMode = 'legacy';
        // Fall back only on an explicit unsupported-command reply. Never drop a
        // negotiated descriptor because of a timeout, parse failure or target error.
        const infoOut = await client.monitor('magic_info').catch(error => {
            if (!error.unsupported) { throw error; }
            return undefined;
        });
        let structured = parseMagicInfo(infoOut, { requireNewline: true });
        if (infoOut !== undefined && !structured) {
            throw new Error('Missing MAGIC_INFO_V1 payload from magic_info.');
        }
        if (structured?.probe.caps.includes(IDENTITY_CAP)) {
            const upgraded = parseMagicInfo(await client.monitor('magic_info identity-v1'), { requireNewline: true });
            if (!upgraded || (upgraded.target.canFlash && !upgraded.target.identity &&
                (upgraded.target.uid || /^STM32/i.test(upgraded.target.driver)))) {
                throw new Error('Incomplete magic_info identity-v1 response. Missing target.identity.');
            }
            structured = upgraded;
            magicInfoMode = 'identity-v1';
        }

        const clampFlashRegions = (flashRegions, flashStart, flashBytes) => flashRegions.map(region => (
            region.start === flashStart
                ? { start: region.start, end: region.start + flashBytes, length: flashBytes }
                : region
        ));

        if (structured) {
            if (!structured.target.attached) {
                throw new Error(structured.target.error || 'Probe reported target is not attached.');
            }
            const t = structured.target;
            const id = t.identity;
            const driver = t.driver || chosen.driver;
            const familyMeta = id ? undefined : (resolveStm32FamilyByDriver(driver) ??
                (t.family ? resolveStm32FamilyByDriver(t.family) : undefined));

            const hasNoInternalFlash = id?.flashSizeEncoding === 'none';
            const preferredStart = id ? id.flashStart : undefined;
            const primaryFlash = hasNoInternalFlash
                ? undefined
                : selectPrimaryFlashRegion(memoryMap.flashRegions, preferredStart);

            if (!hasNoInternalFlash && t.mapValid && t.canFlash && !t.error && !primaryFlash) {
                throw new Error(preferredStart !== undefined
                    ? `Probe memory map has no flash region matching descriptor flash_start 0x${preferredStart.toString(16)}.`
                    : 'Probe memory-map XML contains no flash regions.');
            }

            const flashStart = hasNoInternalFlash
                ? 0
                : (primaryFlash?.start ?? id?.flashStart ?? memoryMap.flashStart ?? 0);
            const primaryFlashBytes = hasNoInternalFlash ? 0 : (primaryFlash?.length ?? 0);

            let bounds = {
                flashMapKiB: hasNoInternalFlash ? 0 : (t.flashMapKiB ?? Math.round(primaryFlashBytes / 1024)),
                flashSignatureKiB: t.flashSignatureKiB,
                flashKiB: hasNoInternalFlash ? 0 : Math.round(primaryFlashBytes / 1024),
                flashBytes: primaryFlashBytes,
                clamped: false
            };
            if (!hasNoInternalFlash && t.mapValid && !t.error && primaryFlashBytes > 0) {
                bounds = reconcileFlashBounds({
                    mapFlashBytes: primaryFlashBytes,
                    signatureKiB: t.flashSignatureKiB,
                    usableKiB: t.flashUsableKiB,
                    flashSizeEncoding: id?.flashSizeEncoding
                });
                if (bounds.clamped) {
                    onOutput(`Memory map reported ${bounds.flashMapKiB} KiB; bounded to verified flash signature ${bounds.flashKiB} KiB.\n`);
                }
            }

            const result = {
                source: 'magic_info',
                magicInfoMode,
                protocolVersion: structured.proto,
                probeCaps: structured.probe.caps,
                firmware: structured.probe.fw,
                eraseRegions: memoryMap.eraseRegions,
                tier: t.uid ? 'stm32-uid' : 'generic-memory-map',
                mode: 'memory-map',
                driver,
                family: t.family ?? familyMeta?.family,
                cpuid: t.cpuid,
                deviceId: t.deviceId,
                uid: t.uid,
                uidStatus: t.uidStatus,
                uidFormat: t.uidFormat,
                identity: id,
                mapValid: t.mapValid,
                canFlash: hasNoInternalFlash ? false : t.canFlash,
                error: t.error,
                dbgmcuAddr: id ? id.deviceAddr : familyMeta?.dbgmcuAddr,
                flashSizeAddr: id ? id.flashSizeAddr : familyMeta?.flashSizeAddr,
                uidBase: id ? id.uidAddr : familyMeta?.uidBase,
                flashStart,
                flashRegions: hasNoInternalFlash ? [] : clampFlashRegions(memoryMap.flashRegions, flashStart, bounds.flashBytes),
                ramRegions: memoryMap.ramRegions,
                flashMapKiB: bounds.flashMapKiB,
                flashSignatureKiB: bounds.flashSignatureKiB,
                flashKiB: bounds.flashKiB,
                flashBytes: bounds.flashBytes
            };

            // Check that the descriptor can produce usable guards before offering a write.
            if (result.identity && result.canFlash && result.mapValid && !result.error) {
                buildDescriptorGuardPlan(result);
            }

            await client.request('D').catch(() => {});
            return result;
        }

        // Legacy STM32 register reads assume a known UID96 layout.
        if (!memoryMap.flashRegions.length) {
            throw new Error('Probe memory-map XML contains no flash regions.');
        }
        const cpuid = await client.readUInt32LE(CPUID_ADDR);
        if (cpuid === undefined) {
            throw new Error('Could not read ARM CPUID (0xE000ED00) from target.');
        }
        const familyMeta = resolveStm32FamilyByDriver(chosen.driver);
        let deviceId;
        let signatureKiB;
        let uid;
        let uidStatus = 'unsupported';
        let uidFormat;
        if (familyMeta) {
            deviceId = await client.readUInt32LE(familyMeta.dbgmcuAddr);
            if (familyMeta.flashSizeAddr !== undefined) {
                const rawSig = await client.readUInt16LE(familyMeta.flashSizeAddr);
                if (rawSig === undefined || rawSig === 0 || rawSig === 0xffff) {
                    throw new Error('Invalid target flash size signature from legacy STM32 probe. Managed flash blocked.');
                }
                signatureKiB = rawSig;
            }
            const uidBuf = await client.readMemory(familyMeta.uidBase, 12);
            const parsedUid = formatUidWords(uidBuf, 3);
            if (parsedUid) {
                uid = parsedUid;
                uidStatus = 'ok';
                uidFormat = UID_FORMAT_96;
            } else {
                uidStatus = 'read_error';
            }
        }
        const bounds = reconcileFlashBounds({ mapFlashBytes: memoryMap.flashBytes, signatureKiB });
        if (bounds.clamped) {
            onOutput(`Memory map reported ${bounds.flashMapKiB} KiB; bounded to verified flash signature ${bounds.flashKiB} KiB.\n`);
        }
        await client.request('D').catch(() => {});
        return {
            source: 'rsp-memory-map',
            eraseRegions: memoryMap.eraseRegions,
            magicInfoMode: 'none',
            tier: uid ? 'stm32-uid' : 'generic-memory-map',
            mode: 'memory-map',
            driver: chosen.driver,
            family: familyMeta?.family,
            cpuid,
            deviceId,
            uid,
            uidStatus,
            uidFormat,
            mapValid: true,
            canFlash: true,
            error: undefined,
            dbgmcuAddr: familyMeta?.dbgmcuAddr,
            flashSizeAddr: familyMeta?.flashSizeAddr,
            uidBase: familyMeta?.uidBase,
            flashStart: memoryMap.flashStart,
            flashRegions: clampFlashRegions(memoryMap.flashRegions, memoryMap.flashStart, bounds.flashBytes),
            ramRegions: memoryMap.ramRegions,
            flashMapKiB: bounds.flashMapKiB,
            flashSignatureKiB: bounds.flashSignatureKiB,
            flashKiB: bounds.flashKiB,
            flashBytes: bounds.flashBytes
        };
    } finally {
        cleanup();
        socket.destroy();
    }
}

module.exports = { packet, BootstrapClient, initializeProbe, probeCheckConnection, probeScanTargets, probeResetTarget, probeInspectTarget };
