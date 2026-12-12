/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** @file compliance-check.js @brief Verify an ESP32-S3 firmware (or mock probe) against docs/FIRMWARE_ICD.md. */
// Chạy kiểm thử nghiệm thu firmware ESP32-S3: npm run compliance -- <probe-ip> [gdb-port] [discovery-port]
const net = require('node:net');
const { validateSettings } = require('../src/core/config');
const { discoverProbes } = require('../src/probe/discovery');
const { probeCheckConnection, probeScanTargets, probeInspectTarget } = require('../src/probe/rsp');

function liveWatchRequest(host, port, payload, timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ host, port });
        let settled = false;
        let buffer = '';
        const done = (error, value) => {
            if (settled) { return; }
            settled = true;
            clearTimeout(timer);
            socket.destroy();
            if (error) { reject(error); } else { resolve(value); }
        };
        const timer = setTimeout(() => done(new Error(`Live Watch request timed out after ${timeoutMs} ms`)), timeoutMs);
        socket.on('error', error => done(error));
        socket.on('connect', () => { socket.write(JSON.stringify(payload) + '\n'); });
        socket.on('data', chunk => {
            buffer += chunk.toString('utf8');
            const nl = buffer.indexOf('\n');
            if (nl < 0) { return; }
            try { done(undefined, JSON.parse(buffer.slice(0, nl))); }
            catch (error) { done(new Error(`Invalid Live Watch JSON: ${error.message}`)); }
        });
    });
}

async function runCompliance({ host, port = 2022, discoveryPort = 2023, log = console.log }) {
    const config = validateSettings({ host, port, discoveryPort, remoteTimeoutSeconds: 5 });
    const results = [];
    const record = (name, status, detail) => {
        results.push({ name, status, detail });
        log(`[${status}] ${name}: ${detail}`);
    };

    // 1. UDP Discovery check
    let discovered;
    try {
        const probes = await discoverProbes({ port: config.discoveryPort, timeoutMs: 800, targets: [config.host] });
        discovered = probes[0];
        if (discovered) {
            const caps = discovered.caps?.length ? `caps=[${discovered.caps.join(',')}]` : 'caps=[]';
            record('UDP Discovery v1', 'PASS', `${discovered.name} [${discovered.id}] port=${discovered.port} busy=${discovered.busy} ${caps}`);
        } else {
            record('UDP Discovery v1', 'WARN', `No reply on UDP ${config.discoveryPort} (optional for legacy firmware)`);
        }
    } catch (error) {
        record('UDP Discovery v1', 'WARN', error.message);
    }

    const effectivePort = discovered?.port ?? config.port;
    const rspConfig = { ...config, port: effectivePort };

    // 2. TCP GDB RSP handshake & RTT latency (3 samples, pausing briefly for single-client socket cleanup)
    const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
    let rspOk = false;
    try {
        const samples = [];
        let version = '';
        for (let i = 0; i < 3; i++) {
            if (i > 0) { await pause(40); }
            const checked = await probeCheckConnection(rspConfig);
            samples.push(checked.latencyMs);
            version = checked.version;
        }
        rspOk = true;
        const avg = Math.round(samples.reduce((a, b) => a + b, 0) / samples.length);
        record('TCP GDB RSP + version', 'PASS', `${version} (RTT min/avg/max = ${Math.min(...samples)}/${avg}/${Math.max(...samples)} ms)`);
    } catch (error) {
        record('TCP GDB RSP + version', 'FAIL', error.message);
    }

    // 3. SWD scan via RSP & 4. 2-Tier Memory-Map Auto Inspect
    if (rspOk) {
        await pause(40);
        let stage = 'SWD Scan (monitor swd_scan)';
        try {
            const scanned = await probeScanTargets(rspConfig);
            const summary = scanned.targets.map(t => `#${t.index} ${t.driver}`).join(', ');
            record('SWD Scan (monitor swd_scan)', 'PASS', `${summary} (${scanned.latencyMs} ms)`);

            await pause(40);
            stage = 'Auto Target Inspect (Memory Map XML)';
            const auto = await probeInspectTarget(rspConfig);
            if (auto) {
                if ((auto.mapValid === false && auto.identity?.flashSizeEncoding !== 'none') || auto.uidStatus === 'read_error') {
                    throw new Error(auto.error || 'Invalid memory map or UID read failure.');
                }
                const uidText = auto.uid ? `UID=${auto.uid} (${auto.uidFormat})` : `uid=${auto.uidStatus}`;
                const boundText = auto.flashSignatureKiB && auto.flashMapKiB !== auto.flashKiB
                    ? `${auto.flashKiB} KiB verified (map ${auto.flashMapKiB} KiB)`
                    : `${auto.flashKiB} KiB`;
                record('Auto Target Inspect (Memory Map XML)', 'PASS',
                    `[${auto.source}] ${auto.driver} · Flash ${boundText} @ 0x${auto.flashStart.toString(16).padStart(8, '0')} · map=${auto.mapValid} · flash=${auto.canFlash} · ${uidText}`);
            } else {
                record('Auto Target Inspect (Memory Map XML)', 'WARN', 'Probe did not return qXfer:memory-map:read XML (will fall back to static STM32 GDB inspect)');
            }
        } catch (error) {
            record(stage, 'FAIL', error.message);
        }
    }

    // 4. Live Watch MEM-AP check (when advertised)
    const hasLiveWatch = discovered?.caps?.includes('live-watch');
    if (hasLiveWatch) {
        const lwPort = discovered.liveWatchPort ?? 2024;
        try {
            const pong = await liveWatchRequest(config.host, lwPort, { op: 'ping' });
            if (!pong?.ok || pong.proto !== 1) { throw new Error(`Unexpected ping reply: ${JSON.stringify(pong)}`); }
            const read = await liveWatchRequest(config.host, lwPort, { op: 'read', items: [{ addr: 0x20000000, len: 4 }] });
            if (!read?.ok || !Array.isArray(read.data) || read.data.length !== 1) {
                throw new Error(`Unexpected read reply: ${JSON.stringify(read)}`);
            }
            record('Live Watch MEM-AP (NDJSON)', 'PASS', `TCP :${lwPort} ok (sample 0x20000000=${read.data[0]})`);
        } catch (error) {
            record('Live Watch MEM-AP (NDJSON)', 'FAIL', error.message);
        }
    } else {
        record('Live Watch MEM-AP (NDJSON)', 'SKIP', 'Not advertised in discovery caps');
    }

    const failed = results.filter(item => item.status === 'FAIL');
    return { passed: failed.length === 0, results };
}

if (require.main === module) {
    const [host, portArg, discoveryArg] = process.argv.slice(2);
    if (!host) {
        console.error('Usage: npm run compliance -- <probe-ip> [gdb-port] [discovery-port]');
        process.exit(1);
    }
    runCompliance({
        host,
        port: portArg ? Number(portArg) : 2022,
        discoveryPort: discoveryArg ? Number(discoveryArg) : 2023
    }).then(({ passed }) => {
        console.log(passed ? '\nPASS Firmware ICD compliance check.' : '\nFAIL Firmware ICD compliance check.');
        if (!passed) { process.exitCode = 1; }
    }).catch(error => {
        console.error(`Compliance check error: ${error.message}`);
        process.exitCode = 1;
    });
}

module.exports = { runCompliance };
