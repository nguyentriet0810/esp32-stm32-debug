/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { formatNetworkError, LanTcpTransport, createTransport, createLocalBridge } = require('../src/probe/transport');
const { packet, probeCheckConnection, probeScanTargets } = require('../src/probe/rsp');
const { ProbeService } = require('../src/probe/probe-service');
const { acquireProbeLock, lockIdentity } = require('../src/probe/probe-lock');
const { validateSettings } = require('../src/core/config');
const { inspection, target } = require('./helpers');

async function fakeBmdProbe(t, {
    version = 'Black Magic Probe v2.0.0-esp32\n',
    scan = 'Target voltage: 3.3V\nAvailable Targets:\nNo. Att Driver\n 1      STM32F1 L/M density M3\n',
    attach = 'T05', extended = 'OK'
} = {}) {
    const commands = [];
    const sockets = new Set();
    const server = net.createServer(socket => {
        sockets.add(socket);
        socket.on('close', () => sockets.delete(socket));
        let buffer = '';
        socket.on('data', chunk => {
            buffer += chunk.toString('ascii');
            while (buffer.length) {
                if (/^[+-]/.test(buffer)) { buffer = buffer.slice(1); continue; }
                const end = buffer.indexOf('#');
                if (end < 0 || buffer.length < end + 3) { return; }
                const cmd = buffer.slice(1, end);
                buffer = buffer.slice(end + 3);
                commands.push(cmd);
                socket.write('+');
                if (cmd === '!') {
                    socket.write(packet(extended));
                } else if (cmd.startsWith('vAttach;')) {
                    socket.write(packet(attach));
                } else if (cmd.startsWith('qXfer:memory-map:read:')) {
                    socket.write(packet('')); // Legacy probe explicitly lacks qXfer.
                } else if (cmd.startsWith('qRcmd,')) {
                    const monitor = Buffer.from(cmd.slice(6), 'hex').toString('utf8');
                    const text = monitor === 'version' ? version : monitor === 'swd_scan' ? scan : '';
                    if (text) {
                        const out = packet('O' + Buffer.from(text, 'utf8').toString('hex'));
                        // Fragment across two writes to verify TCP reassembly.
                        socket.write(out.subarray(0, 5));
                        socket.write(out.subarray(5));
                    }
                    socket.write(packet('OK'));
                } else {
                    socket.write(packet('OK'));
                }
            }
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
        sockets.forEach(s => s.destroy());
        await new Promise(resolve => server.close(resolve));
    });
    return {
        commands,
        config: validateSettings({ host: '127.0.0.1', port: server.address().port, remoteTimeoutSeconds: 2 })
    };
}

test('formatNetworkError produces actionable LAN diagnostics for common OS socket errors', () => {
    assert.match(formatNetworkError({ code: 'ECONNREFUSED' }, '192.168.1.50:2022'), /refused/i);
    assert.match(formatNetworkError({ code: 'ETIMEDOUT' }, '192.168.1.50:2022'), /AP\/Client Isolation/i);
    assert.match(formatNetworkError({ code: 'EHOSTUNREACH' }, '192.168.1.50:2022'), /same LAN subnet/i);
    assert.match(formatNetworkError({ code: 'ENOTFOUND' }, 'magic.local:2022'), /mDNS\/DNS/i);
    assert.match(formatNetworkError({ code: 'ECONNRESET' }, '192.168.1.50:2022'), /Another debugger/i);
    assert.throws(() => createTransport({ connectionMode: 'unknown' }), /Unsupported connection mode/);
});

test('LanTcpTransport reports refused connections and respects AbortSignal', async () => {
    const transport = new LanTcpTransport();
    const abort = new AbortController();
    abort.abort();
    await assert.rejects(
        transport.connect({ host: '127.0.0.1', port: 1 }, { signal: abort.signal }),
        /cancelled/i
    );
    // Bind and immediately close to get an unused port that refuses connections.
    const probe = net.createServer();
    await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
    const closedPort = probe.address().port;
    await new Promise(resolve => probe.close(resolve));
    await assert.rejects(
        transport.connect({ host: '127.0.0.1', port: closedPort }, { timeoutMs: 2000 }),
        /refused/i
    );
});

test('fast RSP checkConnection and scanTargets work without ARM GDB and measure latency', async t => {
    const fake = await fakeBmdProbe(t);
    const check = await probeCheckConnection(fake.config);
    assert.equal(check.endpoint, `127.0.0.1:${fake.config.port}`);
    assert.equal(check.version, 'Black Magic Probe v2.0.0-esp32');
    assert.equal(typeof check.latencyMs, 'number');
    assert(check.latencyMs >= 1);

    const scanned = await probeScanTargets(fake.config);
    assert.deepEqual(scanned.targets, [{ index: 1, attached: false, driver: 'STM32F1 L/M density M3' }]);
    assert(scanned.latencyMs >= 1);

    const imposter = await fakeBmdProbe(t, { version: 'Not a probe\n' });
    await assert.rejects(probeCheckConnection(imposter.config), /did not identify/);
});

test('createLocalBridge relays traffic through a custom transport and exposes transport errors', async t => {
    const echoSockets = new Set();
    const echo = net.createServer(socket => {
        echoSockets.add(socket);
        socket.on('close', () => echoSockets.delete(socket));
        socket.pipe(socket);
    });
    await new Promise(resolve => echo.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
        echoSockets.forEach(s => s.destroy());
        await new Promise(resolve => echo.close(resolve));
    });

    let connectCalls = 0;
    const customTransport = {
        connect: (config, options) => {
            connectCalls++;
            return new LanTcpTransport().connect({ host: '127.0.0.1', port: echo.address().port }, options);
        }
    };
    const bridge = await createLocalBridge({ host: 'virtual-probe', port: 2022 }, { transport: customTransport });
    t.after(() => bridge.close());

    const client = net.createConnection({ host: '127.0.0.1', port: bridge.port });
    t.after(() => client.destroy());
    await once(client, 'connect');
    client.write('hello-rsp');
    const [reply] = await once(client, 'data');
    assert.equal(reply.toString(), 'hello-rsp');
    assert.equal(connectCalls, 1);

    const failing = await createLocalBridge({ host: 'offline', port: 2022 }, {
        transport: { connect: async () => { throw new Error('Simulated LAN failure'); } }
    });
    t.after(() => failing.close());
    const client2 = net.createConnection({ host: '127.0.0.1', port: failing.port });
    client2.on('error', () => {});
    await once(client2, 'close');
    assert.match(failing.lastError.message, /Simulated LAN failure/);
});

test('ProbeService uses direct RSP for check/scan without gdbPath and Local Bridge for batch GDB', async t => {
    const fake = await fakeBmdProbe(t);
    const storage = await fs.mkdtemp(path.join(os.tmpdir(), 'magic-transport-test-'));
    t.after(() => fs.rm(storage, { recursive: true, force: true }));

    let capturedScript = '';
    const service = new ProbeService({
        storage,
        transport: new LanTcpTransport(),
        runner: async options => {
            capturedScript = options.script;
            const match = /target extended-remote 127\.0\.0\.1:(\d+)/.exec(options.script);
            assert(match, 'batch GDB must target the local transport bridge');
            // Connect to the bridge port to confirm it relays to the fake probe.
            const sock = net.createConnection({ host: '127.0.0.1', port: Number(match[1]) });
            await once(sock, 'connect');
            sock.write(packet('!'));
            const [chunk] = await once(sock, 'data');
            assert(chunk.toString('ascii').includes('+') || chunk.toString('ascii').includes('OK'));
            sock.destroy();
            return { output: inspection };
        }
    });

    // Check and scan succeed without supplying gdbPath at all.
    const checked = await service.checkConnection(fake.config);
    assert.equal(checked.version, 'Black Magic Probe v2.0.0-esp32');
    const targets = await service.scan(fake.config);
    assert.equal(targets.length, 1);

    // Inspect runs batch GDB through the loopback bridge pointing at 127.0.0.1:<bridgePort>.
    const inspected = await service.inspect({ ...fake.config, gdbPath: process.execPath });
    assert(fake.commands.some(c => c.startsWith('qXfer:memory-map:read:')));
    assert.deepEqual(inspected, target);
    assert.match(capturedScript, /target extended-remote 127\.0\.0\.1:\d+/);
    assert(!capturedScript.includes(`target extended-remote ${fake.config.host}:${fake.config.port}`));
});

test('invalid vAttach response must not trigger legacy GDB inspection', async t => {
    const fake = await fakeBmdProbe(t, { attach: 'OK' });
    const service = new ProbeService({ transport: new LanTcpTransport(), runner: () => assert.fail('unexpected GDB') });
    await assert.rejects(service.inspect(fake.config), /Unexpected attach/);
});

test('acquireProbeLock prioritizes canonical probeId across different hostnames/IPs', async () => {
    const namespace = `test-${crypto.randomUUID()}`;
    assert.equal(lockIdentity({ host: '192.168.1.10', port: 2022, probeId: 'MAGIC-A1B2C3' }).key, 'probe:magic-a1b2c3');
    assert.equal(lockIdentity({ host: '192.168.1.10', port: 2022 }).key, 'endpoint:192.168.1.10:2022');

    const release = await acquireProbeLock({ host: '192.168.1.10', port: 2022, probeId: 'magic-a1b2c3' }, namespace);
    try {
        await assert.rejects(
            acquireProbeLock({ host: 'magic-a1b2c3.local', port: 2022, probeId: 'MAGIC-A1B2C3' }, namespace),
            /owned/
        );
    } finally {
        await release();
    }
});
