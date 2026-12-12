/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const extension = require('./extension_under_test.cjs');
/** @file test_extension_live_watch.cjs @brief Hardware contract test using folder 04 unchanged. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { validateSettings } = extension.require('src/core/config');
const { runCompliance } = require('./probe_contract.cjs');
const { LiveWatchClient } = extension.require('src/probe/live-watch');
const { probeResetTarget } = extension.require('src/probe/rsp');

async function main() {
    const host = process.argv[2];
    assert(host, 'Usage: node tools/test_extension_live_watch.cjs <probe-ip> [report-path] [known-uptime-address]');
    const uptimeAddress = process.argv[4] === undefined ? undefined : Number(process.argv[4]);
    assert(uptimeAddress === undefined || (Number.isInteger(uptimeAddress) &&
        uptimeAddress >= 0x20000000 && uptimeAddress <= 0x2004fffc));
    const config = validateSettings({ probeId: process.env.MAGIC_PROBE_ID, host, port: 2022, liveWatchPort: 2024 });
    const compliance = await runCompliance({ host });
    assert(compliance.results.every(item => item.status === 'PASS'), 'Every ICD check must pass');
    const errors = [];
    const samples = [];
    const client = new LiveWatchClient({
        onError: error => errors.push(error.message),
        onUpdate: watches => {
            if (watches.every(item => item.rawHex)) {
                samples.push({ time: Date.now(), values: watches.map(item => item.value) });
            }
        }
    });
    client.addWatch({ name: 'target SRAM', address: 0x20000000, type: 'hex' });
    client.addWatch({ name: 'CPUID', address: 0xe000ed00, type: 'hex' });
    client.addWatch({ name: 'DHCSR', address: 0xe000edf0, type: 'hex' });
    if (uptimeAddress !== undefined) {
        client.addWatch({ name: 'known uptime ms', address: uptimeAddress, type: 'uint32' });
    }
    // Only the explicitly selected acceptance fixture is reset. Its freshly
    // initialized uptime proves the new direct-RSP reset actually restarted it.
    const resetStarted = Date.now();
    const reset = uptimeAddress !== undefined ? await probeResetTarget(config) : undefined;
    try {
        await client.start(config, { rateHz: 20 });
        await new Promise(resolve => setTimeout(resolve, 3000));
    } finally {
        client.stop();
    }
    assert.deepEqual(errors, []);
    assert(samples.length >= 20, `Only ${samples.length} valid samples`);
    const cpuid = Number(samples[0].values[1]);
    assert([0x4100c230, 0x4100c240].includes((cpuid & 0xff00fff0) >>> 0));
    assert(samples.every(sample => Number(sample.values[1]) === cpuid));
    assert(samples.every(sample => (Number(sample.values[2]) & (1 << 17)) === 0), 'Target halted');
    const first = samples[0];
    const last = samples.at(-1);
    const elapsed = last.time - first.time;
    const report = { compliance, cpuid: `0x${cpuid.toString(16)}`,
        samples: samples.length, elapsed_ms: elapsed, cpu_halted: false };
    if (uptimeAddress !== undefined) {
        assert(Number(first.values[3]) <= first.time - resetStarted + 2000,
            'Direct-RSP reset did not restart fixture uptime');
        const delta = (Number(last.values[3]) - Number(first.values[3])) >>> 0;
        assert(delta / elapsed > 0.8 && delta / elapsed < 1.2, `Uptime delta ${delta} / ${elapsed} ms`);
        report.uptime_delta_ms = delta;
        report.direct_rsp_reset = reset;
    }
    if (process.argv[3]) {
        fs.writeFileSync(process.argv[3], JSON.stringify(report, null, 2) + '\n');
    }
    console.log('PASS actual extension LiveWatchClient:', JSON.stringify(report));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
