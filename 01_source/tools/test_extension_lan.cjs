/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
// Exercise the packaged transport against a real, idle probe. No scan, attach or target write.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const extension = require('./extension_under_test.cjs');
const { verifyProbe } = require('./hil_probe.cjs');
const { LanTcpTransport } = extension.require('src/probe/transport');
const { discoverProbes } = extension.require('src/probe/discovery');
const { BootstrapClient, probeCheckConnection } = extension.require('src/probe/rsp');

async function main() {
    const config = { host: process.argv[2], probeId: process.env.MAGIC_PROBE_ID,
        port: 2022, liveWatchPort: 2024, discoveryPort: 2023 };
    const output = path.resolve(process.argv[3]);
    assert(output.startsWith(path.resolve(__dirname, '..') + path.sep));
    const probe = await verifyProbe(config);
    const report = { firmware: probe.fw, extension: extension.version, verified: [], lookups: [] };
    const transport = new LanTcpTransport({
        onVerified: found => report.verified.push(found.host),
        discover: async options => {
            const replies = await discoverProbes(options);
            report.lookups.push({ unicast: options.targets.length === 1 ? options.targets[0] : null,
                matches: replies.length, busy: replies[0]?.busy });
            return replies;
        }
    });
    // Simulate a wrong cached address. The broadcast reply and both TCP endpoints are real.
    const stale = { ...config, host: '127.0.0.1', port: 22022, liveWatchPort: 22024 };
    const check = await probeCheckConnection(stale, { transport });
    assert.equal(check.endpoint, config.host + ':' + config.port);
    assert.equal(report.lookups[0].matches, 0);
    assert.equal(report.lookups[1].matches, 1);
    report.staleHint = check.endpoint;
    await delay(250);
    const unknown = new LanTcpTransport();
    let opens = 0;
    unknown.openSocket = () => { opens++; throw Error('Unexpected TCP attempt'); };
    const wrongId = config.probeId.slice(0, -1) + (config.probeId.endsWith('0') ? '1' : '0');
    await assert.rejects(unknown.connect({ ...config, probeId: wrongId }), /Cannot verify probe/);
    assert.equal(opens, 0);
    report.wrongIdTcpAttempts = opens;
    const owner = await transport.connect(stale);
    const client = new BootstrapClient(owner, { timeoutMs: 3000 });
    try {
        assert.equal(owner.remoteAddress, config.host);
        await delay(50);
        const start = Date.now();
        await assert.rejects(transport.connect(config), /currently busy/);
        report.busyRejectMs = Date.now() - start;
        assert(report.lookups.slice(-2).every(item => item.busy));
        const live = await transport.connect(stale, { channel: 'live' });
        try {
            assert.equal(live.remotePort, config.liveWatchPort);
            live.setTimeout(3000, () => live.destroy(new Error('Ping timeout')));
            live.write('{"op":"ping"}\n');
            let line = '';
            for await (const chunk of live) {
                line += chunk.toString();
                if (line.includes('\n')) break;
                assert(line.length < 4096);
            }
            const ping = JSON.parse(line);
            assert(ping.ok && ping.proto === 1);
            report.liveDuringBusy = true;
        } finally { live.destroy(); }
        report.ownerReply = '';
        owner.on('data', bytes => { report.ownerReply += bytes.toString('ascii'); });
        assert.equal(await client.request('!'), 'OK');
        report.ownerResponsive = true;
    } finally { owner.destroy(); }
    const next = await probeCheckConnection(config, { transport });
    assert.equal(next.endpoint, check.endpoint);
    assert.deepEqual(report.verified, [config.host, config.host, config.host]);
    report.released = true;
    fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
    console.log('PASS stale address, unknown ID, busy GDB, live ping and next session');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
