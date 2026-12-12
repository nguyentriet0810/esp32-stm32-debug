/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
/** Inspect with packaged client, then check retained RAM map bounds after detach.
 * Reads only. The hardware acceptance caller supplies a readable, awake target.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const extension = require('./extension_under_test.cjs');
const { probeInspectTarget } = extension.require('src/probe/rsp');
const root = path.resolve(__dirname, '..');
const host = process.argv[2] || '192.168.137.250';
const output = path.resolve(process.argv[3] || path.join(root, '.cache/live-map.json'));
assert(output.toLowerCase().startsWith((root + path.sep).toLowerCase()));
function read(items, batches) {
    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ host, port: 2024 });
        socket.setNoDelay(true);
        let data = '', done = false;
        const replies = [];
        const timer = setTimeout(() => finish(new Error('Live map request timeout')), 3000);
        function finish(error, value) {
            if (done) return;
            done = true; clearTimeout(timer); socket.destroy();
            if (error) reject(error); else resolve(value);
        }
        socket.on('error', finish);
        socket.on('end', () => finish(new Error('Truncated live map reply')));
        socket.on('connect', () => socket.write((JSON.stringify({ op: 'read', items }) + '\n').repeat(batches)));
        socket.on('data', chunk => {
            data += chunk.toString('utf8');
            if (data.length > 8192) return finish(new Error('Oversized live map reply'));
            try {
                while (data.includes('\n')) {
                    const newline = data.indexOf('\n');
                    replies.push(JSON.parse(data.slice(0, newline)));
                    data = data.slice(newline + 1);
                    if (replies.length === batches) return finish(undefined, replies);
                }
            }
            catch (error) { finish(error); }
        });
    });
}
async function main() {
    const target = await probeInspectTarget({ host, probeId: process.env.MAGIC_PROBE_ID, port: 2022, targetIndex: 1,
        clockHz: 400000, connectUnderReset: false });
    assert.equal(target.magicInfoMode, 'identity-v1');
    assert(target.uid && target.mapValid && target.ramRegions.length > 0);
    const ram = target.ramRegions;
    const inside = addr => ram.some(region => addr >= region.start && addr + 4 <= region.end);
    const allowed = ram.slice(0, 4).flatMap(region => [region.start, region.end - 4]);
    // Specifically include addresses once allowed by the old F1/F4 aperture.
    const denied = [...new Set([...ram.map(region => region.end), 0x2004fffc])]
        .filter(addr => addr < 0x40000000 && addr <= 0xfffffffc && !inside(addr));
    assert(denied.length > 0, 'No RAM boundary negative case');
    const addresses = [0xe000edf0, ...allowed, ...denied];
    const items = addresses.map(addr => ({ addr, len: 4 }));
    const samples = [];
    for (const reply of await read(items, 10)) {
        assert(reply.ok && reply.data.length === addresses.length, reply);
        const dhcsr = Buffer.from(reply.data[0], 'hex').readUInt32LE();
        assert.equal(dhcsr & (1 << 17), 0, 'Map read halted the core');
        for (let item = 1; item <= allowed.length; item++)
            assert.match(reply.data[item], /^[0-9a-f]{8}$/i);
        assert(reply.data.slice(1 + allowed.length).every(value => value === null), reply);
        samples.push(reply.data);
    }
    fs.writeFileSync(output, JSON.stringify({ extension: extension.version, target,
        allowed, denied, samples, passed: true }, null, 2) + '\n');
    console.log(`PASS retained RAM map: ${allowed.length} boundary reads, ${denied.length} denied addresses, 10 batches, core unhalted`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
