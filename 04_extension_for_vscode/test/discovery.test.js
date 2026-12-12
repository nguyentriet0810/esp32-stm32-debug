/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const dgram = require('node:dgram');
const net = require('node:net');
const { validateSettings, formatClockHz } = require('../src/core/config');
const {
    DISCOVERY_REQUEST,
    computeBroadcastAddresses,
    parseDiscoveryReply,
    discoverProbes
} = require('../src/probe/discovery');
const { LanTcpTransport } = require('../src/probe/transport');

async function fakeDiscoveryResponder(t, replies) {
    const server = dgram.createSocket('udp4');
    server.on('message', (message, rinfo) => {
        if (!message.equals(DISCOVERY_REQUEST)) { return; }
        for (const item of replies) {
            const payload = Buffer.isBuffer(item) ? item : Buffer.from(JSON.stringify(item), 'utf8');
            server.send(payload, rinfo.port, rinfo.address);
        }
    });
    await new Promise(resolve => server.bind(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    return server.address().port;
}

test('validateSettings validates canonical probeId, discoveryPort and formatClockHz formats frequencies', () => {
    const defaults = validateSettings({});
    assert.equal(defaults.probeId, '');
    assert.equal(defaults.discoveryPort, 2023);
    assert.equal(validateSettings({ probeId: ' MAGIC-A1B2C3 ' }).probeId, 'magic-a1b2c3');
    for (const bad of ['ab', 'bad id', 'magic_123', 'id\nquit', 123]) {
        assert.throws(() => validateSettings({ probeId: bad }), /Probe ID/);
    }
    assert.throws(() => validateSettings({ discoveryPort: 0 }), /Discovery UDP port/);
    assert.equal(formatClockHz(100000), '100 kHz');
    assert.equal(formatClockHz(400000), '400 kHz');
    assert.equal(formatClockHz(1000000), '1 MHz');
    assert.equal(formatClockHz(1500000), '1.5 MHz');
    assert.equal(formatClockHz(500), '500 Hz');
});

test('parseDiscoveryReply validates protocol v1 schema and uses remoteAddress instead of JSON IP', () => {
    const good = Buffer.from(JSON.stringify({
        proto: 1, id: 'MAGIC-A1B2C3', name: 'Bench Probe', ip: '10.99.99.99',
        port: 2022, fw: '0.4.0', mode: 'sta', busy: false, rssi: -52
    }));
    const parsed = parseDiscoveryReply(good, '192.168.1.45');
    assert.equal(parsed.id, 'magic-a1b2c3');
    assert.equal(parsed.name, 'Bench Probe');
    assert.equal(parsed.host, '192.168.1.45', 'must always trust rinfo.address, never JSON ip');
    assert.equal(parsed.port, 2022);
    assert.equal(parsed.busy, false);
    assert.equal(parsed.rssi, -52);

    assert.equal(parseDiscoveryReply(Buffer.alloc(600, 65), '192.168.1.45'), undefined);
    assert.equal(parseDiscoveryReply(Buffer.from('not-json'), '192.168.1.45'), undefined);
    assert.equal(parseDiscoveryReply(Buffer.from(JSON.stringify({ proto: 2, id: 'magic-1', name: 'A', port: 2022, busy: false })), '192.168.1.45'), undefined);
    assert.equal(parseDiscoveryReply(Buffer.from(JSON.stringify({ proto: 1, id: 'bad id', name: 'A', port: 2022, busy: false })), '192.168.1.45'), undefined);
    assert.equal(parseDiscoveryReply(Buffer.from(JSON.stringify({ proto: 1, id: 'magic-1', name: 'Bad\nName', port: 2022, busy: false })), '192.168.1.45'), undefined);
    assert.equal(parseDiscoveryReply(Buffer.from(JSON.stringify({ proto: 1, id: 'magic-1', name: 'A', port: 99999, busy: false })), '192.168.1.45'), undefined);
    assert.equal(parseDiscoveryReply(Buffer.from(JSON.stringify({ proto: 1, id: 'magic-1', name: 'A', port: 2022, busy: 'no' })), '192.168.1.45'), undefined);
});

test('computeBroadcastAddresses derives per-interface IPv4 subnet broadcasts and skips loopback/IPv6', () => {
    const broadcasts = computeBroadcastAddresses({
        Loopback: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', internal: true }],
        WiFi: [
            { address: 'fe80::1', netmask: 'ffff:ffff::', family: 'IPv6', internal: false },
            { address: '192.168.1.42', netmask: '255.255.255.0', family: 'IPv4', internal: false }
        ],
        Ethernet: [{ address: '10.20.30.4', netmask: '255.255.0.0', family: 'IPv4', internal: false }]
    });
    assert(broadcasts.includes('192.168.1.255'));
    assert(broadcasts.includes('10.20.255.255'));
    assert(broadcasts.includes('255.255.255.255'));
    assert(!broadcasts.includes('127.255.255.255'));
});

test('discoverProbes collects valid LAN replies, sorts ready probes first, and exits early on probeId match', async t => {
    const port = await fakeDiscoveryResponder(t, [
        Buffer.from('garbage packet'),
        { proto: 1, id: 'magic-busy01', name: 'Busy Probe', port: 2022, busy: true, rssi: -40 },
        { proto: 1, id: 'magic-ready1', name: 'Desk Probe', port: 2022, fw: '0.4.0', mode: 'sta', busy: false, rssi: -60 }
    ]);

    const probes = await discoverProbes({ port, timeoutMs: 250, targets: ['127.0.0.1'] });
    assert.equal(probes.length, 2);
    assert.equal(probes[0].id, 'magic-ready1', 'ready probes must sort ahead of busy probes');
    assert.equal(probes[1].id, 'magic-busy01');

    const started = performance.now();
    const targeted = await discoverProbes({ port, timeoutMs: 2000, targets: ['127.0.0.1'], probeId: 'MAGIC-READY1' });
    const elapsed = performance.now() - started;
    assert.equal(targeted.length, 1);
    assert.equal(targeted[0].id, 'magic-ready1');
    assert(elapsed < 1000, `expected early resolution on probeId match, took ${elapsed} ms`);
});

test('LanTcpTransport auto-rediscovers moved DHCP probe by probeId and reports busy probes clearly', async t => {
    // 1. Obtain a closed port simulating a stale DHCP IP.
    const stale = net.createServer();
    await new Promise(resolve => stale.listen(0, '127.0.0.1', resolve));
    const stalePort = stale.address().port;
    await new Promise(resolve => stale.close(resolve));

    // 2. Start a live TCP server simulating the probe at its newly assigned DHCP endpoint.
    const liveSockets = new Set();
    const live = net.createServer(socket => {
        liveSockets.add(socket);
        socket.on('close', () => liveSockets.delete(socket));
    });
    await new Promise(resolve => live.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
        liveSockets.forEach(s => s.destroy());
        await new Promise(resolve => live.close(resolve));
    });
    const livePort = live.address().port;

    let persisted;
    const transport = new LanTcpTransport({
        discover: async ({ probeId }) => [{
            id: probeId, name: 'Moved Probe', host: '127.0.0.1', port: livePort, busy: false
        }],
        onEndpointUpdated: async found => { persisted = found; }
    });
    const config = validateSettings({ host: '127.0.0.1', port: stalePort, probeId: 'magic-a1b2c3' });
    const socket = await transport.connect(config, { timeoutMs: 2000 });
    t.after(() => socket.destroy());
    assert.equal(persisted.port, livePort);
    assert.equal(socket.remotePort, livePort);

    // 3. When rediscovery reveals the probe is busy, fail with an actionable busy message.
    const busyTransport = new LanTcpTransport({
        discover: async ({ probeId }) => [{
            id: probeId, name: 'Lab Probe', host: '127.0.0.1', port: livePort, busy: true
        }]
    });
    await assert.rejects(busyTransport.connect(config, { timeoutMs: 2000 }), /currently busy/);
});
