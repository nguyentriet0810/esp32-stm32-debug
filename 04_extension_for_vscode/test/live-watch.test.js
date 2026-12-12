/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { parseDiscoveryReply } = require('../src/probe/discovery');
const { parseWatchAddress, decodeWatchValue, LiveWatchClient } = require('../src/probe/live-watch');
const { startMockProbe } = require('../tools/mock-probe');
const { runCompliance } = require('../tools/compliance-check');

test('parseWatchAddress and decodeWatchValue handle all supported embedded data types', () => {
    assert.equal(parseWatchAddress('0x20000000'), 0x20000000);
    assert.equal(parseWatchAddress('536870912'), 0x20000000);
    assert.throws(() => parseWatchAddress('not-an-address'), /32-bit/);

    assert.equal(decodeWatchValue('ff', 'uint8', 1), '255');
    assert.equal(decodeWatchValue('fe', 'int8', 1), '-2');
    assert.equal(decodeWatchValue('e803', 'uint16', 2), '1000');
    assert.equal(decodeWatchValue('0cff', 'int16', 2), '-244');
    assert.equal(decodeWatchValue('01000000', 'uint32', 4), '1');
    assert.equal(decodeWatchValue('ffffffff', 'int32', 4), '-1');
    const floatBuf = Buffer.alloc(4);
    floatBuf.writeFloatLE(25.5, 0);
    assert.equal(decodeWatchValue(floatBuf.toString('hex'), 'float32', 4), '25.5');
    assert.equal(decodeWatchValue('78563412', 'hex', 4), '0x12345678');
});

test('parseDiscoveryReply validates optional caps and liveWatchPort from ICD v1.1', () => {
    const packet = Buffer.from(JSON.stringify({
        proto: 1, id: 'magic-s301', name: 'S3 Probe', port: 2022,
        busy: false, caps: ['SWD', 'live-watch', 'swd'], liveWatchPort: 2024
    }));
    const parsed = parseDiscoveryReply(packet, '192.168.1.99');
    assert.deepEqual(parsed.caps, ['swd', 'live-watch']);
    assert.equal(parsed.liveWatchPort, 2024);

    const badCaps = Buffer.from(JSON.stringify({
        proto: 1, id: 'magic-s301', name: 'S3', port: 2022, busy: false, caps: ['bad cap!']
    }));
    assert.equal(parseDiscoveryReply(badCaps, '192.168.1.99'), undefined);
});

test('LiveWatchClient polls mock-probe SRAM live and compliance-check passes against mock-probe', async t => {
    const mock = await startMockProbe({ chip: 'f411', host: '127.0.0.1', port: 0, discoveryPort: 0, liveWatchPort: 0 });
    t.after(() => mock.close());

    // 1. Run ICD compliance check end-to-end against mock probe.
    const report = await runCompliance({ host: '127.0.0.1', port: mock.rspPort, discoveryPort: mock.discoveryPort });
    assert.equal(report.passed, true);
    assert(report.results.some(r => r.name.includes('UDP Discovery') && r.status === 'PASS'));
    assert(report.results.some(r => r.name.includes('Live Watch') && r.status === 'PASS'));

    // 2. Connect LiveWatchClient and verify live decoding + fault handling + format switching.
    let updates = 0;
    const client = new LiveWatchClient({ onUpdate: () => { updates++; } });
    t.after(() => client.stop());

    const tick = client.addWatch({ name: 'tick_ms', address: 0x20000000, type: 'uint32' });
    const temp = client.addWatch({ name: 'temperature_c', address: 0x20000008, type: 'float32' });
    const fault = client.addWatch({ name: 'unmapped', address: 0xdeadbeef, type: 'uint32' });

    await client.start({ host: '127.0.0.1', liveWatchPort: mock.liveWatchPort }, { rateHz: 20 });
    assert.equal(client.running, true);
    assert(updates >= 1);
    assert(/^\d+$/.test(tick.value));
    assert(Number.isFinite(Number(temp.value)));
    assert.equal(fault.value, '<fault>');

    client.updateWatchType(tick.id, 'hex');
    assert.match(tick.value, /^0x[0-9a-f]{8}$/);
    client.stop();
    assert.equal(client.running, false);
});

test('LiveWatchClient treats transient SWD_BUSY without dropping the session', async t => {
    const sockets = new Set();
    let reads = 0;
    const server = net.createServer(socket => {
        sockets.add(socket);
        socket.on('close', () => sockets.delete(socket));
        let buf = '';
        socket.on('data', chunk => {
            buf += chunk.toString('utf8');
            let nl;
            while ((nl = buf.indexOf('\n')) >= 0) {
                const req = JSON.parse(buf.slice(0, nl));
                buf = buf.slice(nl + 1);
                if (req.op === 'ping') {
                    socket.write(JSON.stringify({ ok: true, proto: 1 }) + '\n');
                } else {
                    reads++;
                    if (reads === 1) {
                        socket.write(JSON.stringify({ ok: false, code: 'SWD_BUSY', error: 'GDB busy' }) + '\n');
                    } else {
                        socket.write(JSON.stringify({ ok: true, data: ['2a000000'] }) + '\n');
                    }
                }
            }
        });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(async () => {
        sockets.forEach(s => s.destroy());
        await new Promise(resolve => server.close(resolve));
    });

    const statuses = [];
    const client = new LiveWatchClient({ onStatus: s => statuses.push(s) });
    t.after(() => client.stop());
    const item = client.addWatch({ name: 'val', address: 0x20000000, type: 'uint32' });
    await client.start({ host: '127.0.0.1', liveWatchPort: server.address().port }, { rateHz: 20 });
    assert(statuses.some(s => /SWD busy/i.test(s)));
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.equal(item.value, '42');
    assert.equal(client.running, true);
});
