/* SPDX-License-Identifier: GPL-3.0-or-later */
'use strict';
const assert = require('node:assert/strict');
const extension = require('./extension_under_test.cjs');
const { discoverProbes } = extension.require('src/probe/discovery');

// Raw SWD fixtures use fixed ports and an explicit IPv4 address. Stop if it changed.
async function verifyProbe(config, firmware = process.env.MAGIC_FIRMWARE_VERSION || '0.9.0') {
    assert(require('node:net').isIPv4(config.host), 'Supply the current fixture IPv4 address');
    assert(process.env.MAGIC_EXTENSION_ROOT, 'Select the extracted test VSIX with MAGIC_EXTENSION_ROOT');
    assert.equal(extension.version, process.env.MAGIC_EXTENSION_VERSION || '0.9.0');
    const probeId = process.env.MAGIC_PROBE_ID;
    assert.match(probeId || '', /^magic-[0-9a-f]{12}$/, 'Set MAGIC_PROBE_ID from the physical probe');
    const lookup = async () => {
        const replies = await discoverProbes({ probeId, port: config.discoveryPort || 2023,
            targets: [config.host], timeoutMs: 1000 });
        return replies.find(item => item.id === probeId && item.host === config.host);
    };
    let probe = await lookup();
    if (probe?.busy) {
        await new Promise(resolve => setTimeout(resolve, 210));
        probe = await lookup();
    }
    assert(probe, 'Expected probe not found at the fixture address');
    assert.equal(probe.fw, firmware);
    assert.equal(probe.port, config.port);
    assert.equal(probe.liveWatchPort, config.liveWatchPort || 2024);
    assert(probe.caps.includes('live-watch'));
    assert.equal(probe.busy, false, 'Probe already in use');
    return probe;
}
module.exports = { verifyProbe };
