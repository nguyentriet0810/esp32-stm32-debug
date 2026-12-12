/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** Hardware contract checks using production modules from the selected VSIX.
 * Release VSIX archives intentionally omit developer tools/compliance-check.js.
 */
const assert = require('node:assert/strict');
const net = require('node:net');
const extension = require('./extension_under_test.cjs');
const { validateSettings } = extension.require('src/core/config');
const { verifyProbe } = require('./hil_probe.cjs');
const { probeCheckConnection, probeScanTargets, probeInspectTarget } = extension.require('src/probe/rsp');

function liveRequest(host, port, payload) {
    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ host, port });
        socket.setNoDelay(true);
        let buffer = '';
        const timer = setTimeout(() => finish(new Error('Live Watch contract request timed out')), 3000);
        let settled = false;
        function finish(error, value) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            socket.destroy();
            if (error) reject(error); else resolve(value);
        }
        socket.on('error', finish);
        socket.on('connect', () => socket.write(JSON.stringify(payload) + '\n'));
        socket.on('data', chunk => {
            buffer += chunk.toString('utf8');
            if (buffer.length > 8192) return finish(new Error('Oversized Live Watch reply'));
            const newline = buffer.indexOf('\n');
            if (newline < 0) return;
            try { finish(undefined, JSON.parse(buffer.slice(0, newline))); }
            catch (error) { finish(error); }
        });
        socket.on('end', () => { if (!settled) finish(new Error('Truncated Live Watch reply')); });
    });
}

async function runCompliance({ host, port = 2022, discoveryPort = 2023 }) {
    const config = validateSettings({ host, port, discoveryPort, probeId: process.env.MAGIC_PROBE_ID,
        connectUnderReset: false, clockHz: 400000 });
    const results = [];
    async function check(name, action) {
        try {
            const detail = await action();
            results.push({ name, status: 'PASS', detail });
            console.log(`[PASS] ${name}: ${JSON.stringify(detail)}`);
        } catch (error) {
            results.push({ name, status: 'FAIL', detail: error.message });
            console.log(`[FAIL] ${name}: ${error.message}`);
        }
    }
    let discovered;
    await check('UDP Discovery v1', async () => {
        discovered = await verifyProbe(config);
        return discovered;
    });
    if (!discovered) return { passed: false, extension: extension.version, results };
    await check('TCP GDB RSP + version', async () => {
        const samples = [];
        for (let index = 0; index < 3; index++) {
            const result = await probeCheckConnection(config);
            assert(result.version.includes('Black Magic Probe'));
            samples.push(result.latencyMs);
        }
        return { rtt_ms: samples };
    });
    await check('SWD Scan', async () => {
        const result = await probeScanTargets(config);
        assert(result.targets.some(target => target.index === config.targetIndex));
        return result.targets;
    });
    await check('Identity-v1 + Memory Map', async () => {
        const target = await probeInspectTarget(config);
        assert(target?.canFlash && target.mapValid && !target.error && target.uid);
        assert.equal(target.magicInfoMode, 'identity-v1');
        assert.equal(target.identity.schema, 1);
        return target;
    });
    await check('Live Watch MEM-AP', async () => {
        assert(discovered?.caps.includes('live-watch'));
        const lwPort = discovered.liveWatchPort ?? 2024;
        const ping = await liveRequest(host, lwPort, { op: 'ping' });
        assert(ping.ok && ping.proto === 1);
        const read = await liveRequest(host, lwPort,
            { op: 'read', items: [{ addr: 0x20000000, len: 4 }] });
        assert(read.ok && read.data?.length === 1 && read.data[0] !== null);
        return { port: lwPort, sample: read.data[0] };
    });
    return { passed: results.every(result => result.status === 'PASS'),
        extension: extension.version, results };
}
module.exports = { runCompliance };
